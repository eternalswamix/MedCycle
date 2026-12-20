"""Automated tests for MediCycle AI Expiry Risk Engine and Risk APIs.

Uses an isolated SQLite in-memory database and synthetic test data only.
Never touches the production Supabase PostgreSQL database.
"""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import uuid

import jwt
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.elements import TextClause

from app import create_app
from app.extensions import db
from app.models import (
    InventoryBatch,
    Medicine,
    Organization,
    OrganizationMember,
    Profile,
    RiskAlert,
    SalesRecord,
)
from app.services.risk_engine import _resolve_unit_cost, evaluate_batch_risk


@compiles(TextClause, "sqlite")
def _compile_text_for_sqlite(element, compiler, **kw):
    if element.text.strip().upper() == "NOW()":
        return "CURRENT_TIMESTAMP"
    return element.text


class RiskEngineAndAPITestCase(unittest.TestCase):
    def setUp(self):
        self.jwt_secret = "test-only-hs256-jwt-secret-key-32-bytes"
        self.app = create_app(
            {
                "TESTING": True,
                "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
                "SQLALCHEMY_ENGINE_OPTIONS": {},
                "SUPABASE_JWT_SECRET": self.jwt_secret,
                "SUPABASE_URL": "https://test.supabase.co",
                "RATELIMIT_ENABLED": False,
            }
        )
        self.client = self.app.test_client()
        self.ctx = self.app.app_context()
        self.ctx.push()

        assert self.app.config["SQLALCHEMY_DATABASE_URI"] == "sqlite:///:memory:"
        db.create_all()

        self.today = date.today()

        self.user_profile = Profile(
            id=uuid.uuid4(),
            full_name="Test Owner",
            email="owner@medicycle.test",
        )
        db.session.add(self.user_profile)

        self.org_a = Organization(
            name="Apollo Test Pharmacy",
            org_type="pharmacy",
            city="Bengaluru",
        )
        self.org_b = Organization(
            name="City Test Hospital",
            org_type="hospital",
            city="Mumbai",
        )
        db.session.add_all([self.org_a, self.org_b])
        db.session.flush()

        db.session.add_all([
            OrganizationMember(
                organization_id=self.org_a.id,
                user_id=self.user_profile.id,
                role="owner",
                all_stores_access=True,
                status="active",
            ),
            OrganizationMember(
                organization_id=self.org_b.id,
                user_id=self.user_profile.id,
                role="owner",
                all_stores_access=True,
                status="active",
            ),
        ])

        self.med_a = Medicine(
            organization_id=self.org_a.id,
            name="Amoxicillin 500mg",
            generic_name="Amoxicillin",
            dosage_form="capsule",
            strength="500mg",
            unit_cost=Decimal("10.00"),
        )
        self.med_b = Medicine(
            organization_id=self.org_b.id,
            name="Ceftriaxone 1g",
            generic_name="Ceftriaxone",
            dosage_form="injection",
            strength="1g",
            unit_cost=Decimal("50.00"),
        )
        db.session.add_all([self.med_a, self.med_b])
        db.session.commit()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()

    def _auth_headers(self):
        now = datetime.now(timezone.utc)
        token = jwt.encode(
            {
                "sub": str(self.user_profile.id),
                "email": self.user_profile.email,
                "aud": "authenticated",
                "iss": "https://test.supabase.co/auth/v1",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            self.jwt_secret,
            algorithm="HS256",
        )
        return {"Authorization": f"Bearer {token}"}

    def _headers(self, org_id):
        return {**self._auth_headers(), "X-Organization-Id": str(org_id)}

    def _add_sales(
        self,
        org_id,
        med_id,
        quantity,
        record_type="pharmacy_sale",
        days_ago=5,
    ):
        notes = "Damaged stock writeoff" if record_type == "adjustment_writeoff" else None
        rec = SalesRecord(
            organization_id=org_id,
            medicine_id=med_id,
            record_type=record_type,
            quantity=quantity,
            record_date=self.today - timedelta(days=days_ago),
            notes=notes,
        )
        db.session.add(rec)
        db.session.commit()
        return rec

    def _create_batch_row(
        self,
        org_id,
        med_id,
        batch_number,
        qty,
        days_offset,
        status="active",
    ):
        expiry = self.today + timedelta(days=days_offset)
        batch = InventoryBatch(
            organization_id=org_id,
            medicine_id=med_id,
            batch_number=batch_number,
            quantity_received=qty,
            quantity_remaining=qty,
            manufacture_date=expiry - timedelta(days=365),
            expiry_date=expiry,
            status=status,
        )
        db.session.add(batch)
        db.session.commit()
        return batch

    # 1. Active batch with sufficient demand and zero estimated waste.
    def test_01_active_batch_sufficient_demand_zero_waste(self):
        # 150 units in last 30 days -> 5.0/day; 30 days to expiry -> 150 expected usage
        self._add_sales(self.org_a.id, self.med_a.id, 90, "pharmacy_sale", days_ago=3)
        self._add_sales(self.org_a.id, self.med_a.id, 60, "hospital_ward_usage", days_ago=10)
        # Writeoffs and records older than 30 days must be excluded
        self._add_sales(self.org_a.id, self.med_a.id, 500, "adjustment_writeoff", days_ago=2)
        self._add_sales(self.org_a.id, self.med_a.id, 500, "pharmacy_sale", days_ago=31)

        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-SUFF-01", 100, days_offset=30
        )

        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )

        self.assertEqual(result["avg_daily_demand"], 5.0)
        self.assertEqual(result["expected_usage_before_expiry"], 150.0)
        self.assertEqual(result["estimated_remaining_stock"], 0.0)
        self.assertEqual(result["waste_ratio"], 0.0)
        self.assertEqual(result["estimated_value_at_risk"], 0.0)
        self.assertEqual(result["risk_level"], "LOW")

    # 2. Active batch with significant estimated remaining stock.
    def test_02_active_batch_significant_estimated_remaining_stock(self):
        # 60 units in last 30 days -> 2.0/day; 30 days to expiry -> 60 expected usage -> 40 remaining
        self._add_sales(self.org_a.id, self.med_a.id, 60, "pharmacy_sale", days_ago=5)
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-HIGH-02", 100, days_offset=30
        )

        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )

        self.assertEqual(result["days_to_expiry"], 30)
        self.assertEqual(result["avg_daily_demand"], 2.0)
        self.assertEqual(result["expected_usage_before_expiry"], 60.0)
        self.assertEqual(result["estimated_remaining_stock"], 40.0)
        self.assertEqual(result["waste_ratio"], 0.4)
        self.assertEqual(result["estimated_value_at_risk"], 400.0)
        self.assertEqual(result["risk_level"], "HIGH")

    # 3. Zero-history batch expiring within 30 days.
    def test_03_cold_start_within_30_days(self):
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-CS-30", 50, days_offset=20
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["avg_daily_demand"], 0.0)
        self.assertEqual(result["estimated_remaining_stock"], 50.0)
        self.assertEqual(result["risk_level"], "HIGH")

    # 4. Zero-history batch expiring within 60 days.
    def test_04_cold_start_within_60_days(self):
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-CS-60", 50, days_offset=45
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["avg_daily_demand"], 0.0)
        self.assertEqual(result["risk_level"], "MEDIUM")

    # 5. Already expired batch.
    def test_05_already_expired_batch(self):
        # Even with high demand, safety rule must assign EXPIRED and forbid dispensing
        self._add_sales(self.org_a.id, self.med_a.id, 3000, "pharmacy_sale", days_ago=1)
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-EXP-05", 40, days_offset=-3
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["risk_level"], "EXPIRED")
        self.assertEqual(result["expected_usage_before_expiry"], 0.0)
        self.assertEqual(result["estimated_remaining_stock"], 40.0)
        self.assertEqual(result["waste_ratio"], 1.0)
        self.assertIn("Do not dispense", result["recommendation"])
        self.assertIn("isolate", result["recommendation"].lower())

    # 6. Recalled batch.
    def test_06_recalled_batch(self):
        self._add_sales(self.org_a.id, self.med_a.id, 3000, "pharmacy_sale", days_ago=1)
        batch = self._create_batch_row(
            self.org_a.id,
            self.med_a.id,
            "BATCH-REC-06",
            25,
            days_offset=180,
            status="recalled",
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["risk_level"], "QUARANTINE")
        self.assertEqual(result["expected_usage_before_expiry"], 0.0)
        self.assertEqual(result["estimated_remaining_stock"], 25.0)
        self.assertIn("Do not dispense", result["recommendation"])
        self.assertIn("disposal or manufacturer-return", result["recommendation"])

    # 7. Improperly stored batch.
    def test_07_improperly_stored_batch(self):
        batch = self._create_batch_row(
            self.org_a.id,
            self.med_a.id,
            "BATCH-IMP-07",
            15,
            days_offset=120,
            status="improperly_stored",
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["risk_level"], "QUARANTINE")
        self.assertIn("Do not dispense", result["recommendation"])

    # 8. Quarantined batch.
    def test_08_quarantined_batch(self):
        batch = self._create_batch_row(
            self.org_a.id,
            self.med_a.id,
            "BATCH-QRN-08",
            30,
            days_offset=150,
            status="quarantined",
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["risk_level"], "QUARANTINE")
        self.assertIn("isolate", result["recommendation"].lower())

    # 9. Existing risk alert updated instead of duplicated.
    def test_09_existing_alert_updated_not_duplicated(self):
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "BATCH-UPSERT-09", 50, days_offset=90
        )
        first = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(first["risk_level"], "LOW")

        # Mark existing alert resolved, then change batch status to recalled and re-evaluate
        existing = RiskAlert.query.filter_by(batch_id=batch.id).one()
        existing.is_resolved = True
        db.session.commit()

        batch.status = "recalled"
        db.session.commit()

        second = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(second["risk_level"], "QUARANTINE")
        self.assertFalse(second["is_resolved"])
        self.assertEqual(RiskAlert.query.filter_by(batch_id=batch.id).count(), 1)
        self.assertEqual(second["alert_id"], first["alert_id"])

    # 10. Organization isolation.
    def test_10_organization_isolation(self):
        # Org B has sales and batches; Org A must never see Org B's demand or alerts
        self._add_sales(self.org_b.id, self.med_b.id, 300, "pharmacy_sale", days_ago=2)
        batch_b = self._create_batch_row(
            self.org_b.id, self.med_b.id, "BATCH-ORGB-10", 20, days_offset=10
        )
        evaluate_batch_risk(
            batch=batch_b,
            organization_id=self.org_b.id,
            medicine=self.med_b,
            as_of_date=self.today,
            commit=True,
        )

        # Cross-org evaluation must raise ValueError
        with self.assertRaises(ValueError):
            evaluate_batch_risk(
                batch=batch_b,
                organization_id=self.org_a.id,
                as_of_date=self.today,
            )

        # Org A summary & alerts must remain empty
        res_summary = self.client.get(
            "/api/v1/risk/summary", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_summary.status_code, 200)
        self.assertEqual(res_summary.get_json()["data"]["total_alerts"], 0)

        res_alerts = self.client.get(
            "/api/v1/risk/alerts", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_alerts.status_code, 200)
        self.assertEqual(res_alerts.get_json()["count"], 0)

        # Org A cannot create a batch referencing Org B's medicine (even if body tries to spoof org_id)
        res_cross_post = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "organization_id": str(self.org_b.id),
                "medicine_id": str(self.med_b.id),
                "batch_number": "SPOOF-01",
                "quantity_received": 10,
                "expiry_date": (self.today + timedelta(days=30)).isoformat(),
            },
        )
        self.assertEqual(res_cross_post.status_code, 404)

    # 11. Missing or invalid organization header.
    def test_11_missing_or_invalid_organization_header(self):
        endpoints = [
            ("GET", "/api/v1/batches"),
            ("POST", "/api/v1/batches"),
            ("GET", "/api/v1/risk/summary"),
            ("GET", "/api/v1/risk/alerts"),
            ("POST", "/api/v1/risk/analyze"),
        ]
        for method, path in endpoints:
            res_unauth = self.client.open(path, method=method)
            self.assertEqual(res_unauth.status_code, 401, f"{method} {path}")

            res_missing = self.client.open(
                path, method=method, headers=self._auth_headers()
            )
            self.assertEqual(res_missing.status_code, 400, f"{method} {path}")

            res_bad_uuid = self.client.open(
                path,
                method=method,
                headers={**self._auth_headers(), "X-Organization-Id": "not-a-uuid"},
            )
            self.assertEqual(res_bad_uuid.status_code, 400, f"{method} {path}")

            res_unknown_org = self.client.open(
                path,
                method=method,
                headers={**self._auth_headers(), "X-Organization-Id": str(uuid.uuid4())},
            )
            self.assertEqual(res_unknown_org.status_code, 404, f"{method} {path}")

    # 12. Batch creation triggers risk evaluation (and rolls back atomically on failure).
    def test_12_batch_creation_triggers_risk_evaluation(self):
        self._add_sales(self.org_a.id, self.med_a.id, 60, "pharmacy_sale", days_ago=4)
        expiry = (self.today + timedelta(days=30)).isoformat()

        res = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a.id),
                "batch_number": "BATCH-API-12",
                "quantity_received": 100,
                "manufacture_date": (self.today - timedelta(days=100)).isoformat(),
                "expiry_date": expiry,
                "status": "active",
            },
        )
        self.assertEqual(res.status_code, 201)
        payload = res.get_json()
        self.assertEqual(payload["status"], "success")
        data = payload["data"]
        self.assertEqual(data["quantity_received"], 100)
        self.assertEqual(data["quantity_remaining"], 100)
        self.assertEqual(data["expiry_date"], expiry)
        self.assertEqual(
            data["risk_preview"],
            {
                "days_to_expiry": 30,
                "estimated_remaining_stock": 40.0,
                "risk_level": "HIGH",
            },
        )

        # Verify GET /batches returns the persisted risk_level in FEFO order
        res_get = self.client.get(
            "/api/v1/batches", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_get.status_code, 200)
        self.assertEqual(res_get.get_json()["data"][0]["risk_level"], "HIGH")

        # Verify transaction rollback leaves no orphan batch if risk evaluation fails
        with patch(
            "app.routes.batches.evaluate_batch_risk",
            side_effect=ValueError("simulated risk error"),
        ):
            res_fail = self.client.post(
                "/api/v1/batches",
                headers=self._headers(self.org_a.id),
                json={
                    "medicine_id": str(self.med_a.id),
                    "batch_number": "BATCH-ROLLBACK-12",
                    "quantity_received": 50,
                    "expiry_date": expiry,
                },
            )
            self.assertEqual(res_fail.status_code, 500)
            self.assertIsNone(
                InventoryBatch.query.filter_by(batch_number="BATCH-ROLLBACK-12").first()
            )

    # 13. Risk summary returns all five categories.
    def test_13_risk_summary_all_five_categories(self):
        # Initially all five categories exist with 0 counts
        res_empty = self.client.get(
            "/api/v1/risk/summary", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_empty.status_code, 200)
        empty_data = res_empty.get_json()["data"]
        self.assertEqual(
            empty_data["counts"],
            {"LOW": 0, "MEDIUM": 0, "HIGH": 0, "EXPIRED": 0, "QUARANTINE": 0},
        )

        # Populate one batch for each of the 5 categories
        self._create_batch_row(self.org_a.id, self.med_a.id, "SUM-LOW", 10, 120)
        self._create_batch_row(self.org_a.id, self.med_a.id, "SUM-MED", 10, 45)
        self._create_batch_row(self.org_a.id, self.med_a.id, "SUM-HIGH", 10, 15)
        self._create_batch_row(self.org_a.id, self.med_a.id, "SUM-EXP", 10, -2)
        self._create_batch_row(
            self.org_a.id, self.med_a.id, "SUM-QRN", 10, 90, status="quarantined"
        )

        res_analyze = self.client.post(
            "/api/v1/risk/analyze", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_analyze.status_code, 200)
        self.assertEqual(res_analyze.get_json()["analyzed_count"], 5)

        res_summary = self.client.get(
            "/api/v1/risk/summary", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_summary.status_code, 200)
        summary = res_summary.get_json()["data"]
        self.assertEqual(
            summary["counts"],
            {"LOW": 1, "MEDIUM": 1, "HIGH": 1, "EXPIRED": 1, "QUARANTINE": 1},
        )
        # Urgent units = HIGH(10) + EXPIRED(10) + QUARANTINE(10) = 30
        self.assertEqual(summary["total_urgent_units_at_risk"], 30.0)
        # Total value = 50 units * Rs 10.00 = 500.0
        self.assertEqual(summary["total_estimated_value_at_risk_inr"], 500.0)
        self.assertEqual(summary["currency"], "INR")

    # 14. Risk alerts filter and prioritization work correctly.
    def test_14_risk_alerts_filter_and_priority(self):
        self._create_batch_row(self.org_a.id, self.med_a.id, "FLT-LOW", 10, 120)
        self._create_batch_row(self.org_a.id, self.med_a.id, "FLT-MED", 10, 45)
        self._create_batch_row(self.org_a.id, self.med_a.id, "FLT-HIGH", 10, 15)
        self._create_batch_row(self.org_a.id, self.med_a.id, "FLT-EXP", 10, -2)
        self._create_batch_row(
            self.org_a.id, self.med_a.id, "FLT-QRN", 10, 90, status="recalled"
        )

        self.client.post(
            "/api/v1/risk/analyze", headers=self._headers(self.org_a.id)
        )

        res_all = self.client.get(
            "/api/v1/risk/alerts", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_all.status_code, 200)
        all_alerts = res_all.get_json()["data"]
        self.assertEqual(
            [a["risk_level"] for a in all_alerts],
            ["EXPIRED", "QUARANTINE", "HIGH", "MEDIUM", "LOW"],
        )

        required_fields = {
            "batch_id",
            "batch_number",
            "medicine_name",
            "expiry_date",
            "days_to_expiry",
            "quantity_remaining",
            "estimated_remaining_stock",
            "waste_ratio",
            "estimated_value_at_risk",
            "risk_level",
            "recommendation",
        }
        self.assertTrue(required_fields.issubset(all_alerts[0].keys()))

        res_high = self.client.get(
            "/api/v1/risk/alerts?risk_level=HIGH",
            headers=self._headers(self.org_a.id),
        )
        self.assertEqual(res_high.status_code, 200)
        high_alerts = res_high.get_json()["data"]
        self.assertEqual(len(high_alerts), 1)
        self.assertEqual(high_alerts[0]["batch_number"], "FLT-HIGH")
        self.assertEqual(high_alerts[0]["risk_level"], "HIGH")

        res_invalid = self.client.get(
            "/api/v1/risk/alerts?risk_level=CRITICAL",
            headers=self._headers(self.org_a.id),
        )
        self.assertEqual(res_invalid.status_code, 400)

    def test_15_edge_cases_zero_qty_missing_cost_fefo_and_duplicate_batch(self):
        # Zero quantity remaining & depleted status -> zero division safe, resolved=True
        depleted_batch = self._create_batch_row(
            self.org_a.id,
            self.med_a.id,
            "EDGE-DEP-01",
            100,
            days_offset=20,
            status="depleted",
        )
        depleted_batch.quantity_remaining = 0
        db.session.commit()

        # Missing unit_cost handled safely by helper
        self.assertEqual(
            _resolve_unit_cost(
                SimpleNamespace(unit_cost=None),
                SimpleNamespace(unit_cost=None),
            ),
            Decimal("0.00"),
        )

        result = evaluate_batch_risk(
            batch=depleted_batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(result["waste_ratio"], 0.0)
        self.assertEqual(result["estimated_value_at_risk"], 0.0)
        self.assertEqual(result["risk_level"], "LOW")
        self.assertTrue(result["is_resolved"])

        # POST /batches without manufacture_date works and duplicate returns 409
        expiry_far = (self.today + timedelta(days=90)).isoformat()
        expiry_near = (self.today + timedelta(days=15)).isoformat()
        res_1 = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a.id),
                "batch_number": "EDGE-FEFO-FAR",
                "quantity_received": 40,
                "expiry_date": expiry_far,
            },
        )
        self.assertEqual(res_1.status_code, 201)

        res_2 = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a.id),
                "batch_number": "EDGE-FEFO-NEAR",
                "quantity_received": 40,
                "expiry_date": expiry_near,
            },
        )
        self.assertEqual(res_2.status_code, 201)

        res_dup = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a.id),
                "batch_number": "EDGE-FEFO-NEAR",
                "quantity_received": 40,
                "expiry_date": expiry_near,
            },
        )
        self.assertEqual(res_dup.status_code, 409)

        # Verify FEFO ascending expiry_date ordering
        res_list = self.client.get(
            "/api/v1/batches", headers=self._headers(self.org_a.id)
        )
        self.assertEqual(res_list.status_code, 200)
        batch_numbers = [item["batch_number"] for item in res_list.get_json()["data"]]
        self.assertEqual(
            batch_numbers,
            ["EDGE-FEFO-NEAR", "EDGE-DEP-01", "EDGE-FEFO-FAR"],
        )

    def test_16_exact_30_day_window_boundaries(self):
        # Included: today (days_ago=0) and 29 days ago (30 calendar dates total)
        self._add_sales(self.org_a.id, self.med_a.id, 30, "pharmacy_sale", days_ago=0)
        self._add_sales(self.org_a.id, self.med_a.id, 60, "hospital_ward_usage", days_ago=29)
        # Excluded: 30 days ago (31st calendar date) and future date (-1)
        self._add_sales(self.org_a.id, self.med_a.id, 300, "pharmacy_sale", days_ago=30)
        self._add_sales(self.org_a.id, self.med_a.id, 300, "pharmacy_sale", days_ago=-1)

        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "WIN-30-01", 100, days_offset=30
        )
        result = evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        # Total included = 30 + 60 = 90 -> 90 / 30 = 3.0 / day
        self.assertEqual(result["avg_daily_demand"], 3.0)
        self.assertEqual(result["expected_usage_before_expiry"], 90.0)
        self.assertEqual(result["estimated_remaining_stock"], 10.0)

    def test_17_batch_unit_cost_precedence(self):
        # Batch unit_cost (25.00) must take precedence over medicine unit_cost (10.00)
        batch_with_cost = InventoryBatch(
            organization_id=self.org_a.id,
            medicine_id=self.med_a.id,
            batch_number="COST-BATCH-01",
            quantity_received=20,
            quantity_remaining=20,
            expiry_date=self.today + timedelta(days=15),
            unit_cost=Decimal("25.00"),
            status="active",
        )
        db.session.add(batch_with_cost)
        db.session.commit()

        res_batch_cost = evaluate_batch_risk(
            batch=batch_with_cost,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        # 20 units * 25.00 = 500.00 (not 20 * 10.00 = 200.00)
        self.assertEqual(res_batch_cost["estimated_value_at_risk"], 500.0)

        # Without batch.unit_cost, falls back to medicine.unit_cost (10.00)
        batch_fallback = self._create_batch_row(
            self.org_a.id, self.med_a.id, "COST-MED-02", 20, days_offset=15
        )
        res_med_cost = evaluate_batch_risk(
            batch=batch_fallback,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )
        self.assertEqual(res_med_cost["estimated_value_at_risk"], 200.0)

        # Unit helper: batch -> medicine -> 0.00
        self.assertEqual(
            _resolve_unit_cost(
                SimpleNamespace(unit_cost=Decimal("10.00")),
                SimpleNamespace(unit_cost=Decimal("25.00")),
            ),
            Decimal("25.00"),
        )
        self.assertEqual(
            _resolve_unit_cost(
                SimpleNamespace(unit_cost=Decimal("10.00")),
                SimpleNamespace(unit_cost=None),
            ),
            Decimal("10.00"),
        )
        self.assertEqual(
            _resolve_unit_cost(
                SimpleNamespace(unit_cost=None),
                SimpleNamespace(unit_cost=None),
            ),
            Decimal("0.00"),
        )

    def test_18_put_batch_success_recalculates_and_upserts_risk(self):
        # 60 units sold over 30 days -> 2.0/day; 30 days to expiry -> 60 expected usage
        self._add_sales(self.org_a.id, self.med_a.id, 60, "pharmacy_sale", days_ago=5)
        expiry = (self.today + timedelta(days=30)).isoformat()

        create_res = self.client.post(
            "/api/v1/batches",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a.id),
                "batch_number": "PUT-SUCC-01",
                "quantity_received": 100,
                "expiry_date": expiry,
                "status": "active",
            },
        )
        self.assertEqual(create_res.status_code, 201)
        batch_id = create_res.get_json()["data"]["id"]
        self.assertEqual(create_res.get_json()["data"]["risk_preview"]["risk_level"], "HIGH")

        # Reduce quantity_remaining to 50 -> expected usage 60 covers 50 -> LOW risk
        put_res = self.client.put(
            f"/api/v1/batches/{batch_id}",
            headers=self._headers(self.org_a.id),
            json={"quantity_remaining": 50},
        )
        self.assertEqual(put_res.status_code, 200)
        put_data = put_res.get_json()["data"]
        self.assertEqual(put_data["quantity_remaining"], 50)
        self.assertEqual(put_data["status"], "active")
        self.assertEqual(put_data["risk_preview"]["estimated_remaining_stock"], 0.0)
        self.assertEqual(put_data["risk_preview"]["risk_level"], "LOW")

        # Still only 1 RiskAlert row for this batch
        self.assertEqual(
            RiskAlert.query.filter_by(batch_id=uuid.UUID(batch_id)).count(), 1
        )

        # Update status to recalled -> QUARANTINE
        put_recall = self.client.put(
            f"/api/v1/batches/{batch_id}",
            headers=self._headers(self.org_a.id),
            json={"status": "recalled"},
        )
        self.assertEqual(put_recall.status_code, 200)
        recall_data = put_recall.get_json()["data"]
        self.assertEqual(recall_data["status"], "recalled")
        self.assertEqual(recall_data["risk_preview"]["risk_level"], "QUARANTINE")
        self.assertEqual(recall_data["risk_preview"]["estimated_remaining_stock"], 50.0)

    def test_19_put_batch_invalid_input_and_cross_org_access(self):
        batch_a = self._create_batch_row(
            self.org_a.id, self.med_a.id, "PUT-VAL-01", 50, days_offset=20
        )
        evaluate_batch_risk(
            batch=batch_a,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )

        # Missing / invalid organization header
        self.assertEqual(
            self.client.put(
                f"/api/v1/batches/{batch_a.id}",
                headers=self._auth_headers(),
                json={"quantity_remaining": 10},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                f"/api/v1/batches/{batch_a.id}",
                headers={**self._auth_headers(), "X-Organization-Id": "bad-uuid"},
                json={"quantity_remaining": 10},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                f"/api/v1/batches/{batch_a.id}",
                headers=self._headers(uuid.uuid4()),
                json={"quantity_remaining": 10},
            ).status_code,
            404,
        )

        # Invalid batch_id UUID and unknown batch_id
        self.assertEqual(
            self.client.put(
                "/api/v1/batches/not-a-uuid",
                headers=self._headers(self.org_a.id),
                json={"quantity_remaining": 10},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.put(
                f"/api/v1/batches/{uuid.uuid4()}",
                headers=self._headers(self.org_a.id),
                json={"quantity_remaining": 10},
            ).status_code,
            404,
        )

        # Invalid payloads
        invalid_payloads = [
            {},
            {"quantity_remaining": -1},
            {"quantity_remaining": 51},
            {"quantity_remaining": True},
            {"quantity_remaining": "abc"},
            {"quantity_remaining": None},
            {"status": "unknown_status"},
            {"status": ""},
        ]
        for payload in invalid_payloads:
            res = self.client.put(
                f"/api/v1/batches/{batch_a.id}",
                headers=self._headers(self.org_a.id),
                json=payload,
            )
            self.assertEqual(res.status_code, 400, f"Expected 400 for {payload}")

        # Cross-organization access: Org B cannot update Org A's batch
        res_cross = self.client.put(
            f"/api/v1/batches/{batch_a.id}",
            headers=self._headers(self.org_b.id),
            json={"quantity_remaining": 5, "status": "quarantined"},
        )
        self.assertEqual(res_cross.status_code, 404)
        db.session.refresh(batch_a)
        self.assertEqual(batch_a.quantity_remaining, 50)
        self.assertEqual(batch_a.status, "active")

    def test_20_put_batch_rollback_on_risk_failure(self):
        batch = self._create_batch_row(
            self.org_a.id, self.med_a.id, "PUT-RB-01", 80, days_offset=20
        )
        evaluate_batch_risk(
            batch=batch,
            organization_id=self.org_a.id,
            medicine=self.med_a,
            as_of_date=self.today,
            commit=True,
        )

        with patch(
            "app.routes.batches.evaluate_batch_risk",
            side_effect=ValueError("simulated failure"),
        ):
            res = self.client.put(
                f"/api/v1/batches/{batch.id}",
                headers=self._headers(self.org_a.id),
                json={"quantity_remaining": 10, "status": "quarantined"},
            )
            self.assertEqual(res.status_code, 500)

        db.session.expire_all()
        reloaded = db.session.get(InventoryBatch, batch.id)
        self.assertEqual(reloaded.quantity_remaining, 80)
        self.assertEqual(reloaded.status, "active")
        alert = RiskAlert.query.filter_by(batch_id=batch.id).one()
        self.assertEqual(alert.risk_level, "HIGH")


if __name__ == "__main__":
    unittest.main()
