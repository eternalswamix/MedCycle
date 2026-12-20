"""Automated tests for MediCycle AI Demand Forecasting Engine and APIs.

Uses an isolated SQLite in-memory database and synthetic test data only.
Never touches the production Supabase PostgreSQL database.
"""

from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
import math
import unittest
import uuid

import jwt
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.elements import TextClause

from app import create_app
from app.extensions import db
from app.models import (
    Forecast,
    InventoryBatch,
    Medicine,
    Organization,
    OrganizationMember,
    Profile,
    SalesRecord,
)
from app.services.forecast_engine import (
    build_daily_demand_series,
    generate_forecast,
)


@compiles(TextClause, "sqlite")
def _compile_text_for_sqlite(element, compiler, **kw):
    if element.text.strip().upper() == "NOW()":
        return "CURRENT_TIMESTAMP"
    return element.text


class ForecastEngineAndAPITestCase(unittest.TestCase):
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
            name="Sunrise Test Pharmacy",
            org_type="pharmacy",
            city="Bengaluru",
        )
        self.org_b = Organization(
            name="Metro Test Hospital",
            org_type="hospital",
            city="Pune",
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

        self.med_a1 = Medicine(
            organization_id=self.org_a.id,
            name="Paracetamol 500mg",
            generic_name="Paracetamol",
            dosage_form="tablet",
            strength="500mg",
            unit_type="tablet",
            unit_cost=Decimal("2.50"),
            reorder_lead_time_days=4,
        )
        self.med_a2 = Medicine(
            organization_id=self.org_a.id,
            name="Amoxicillin 500mg",
            generic_name="Amoxicillin",
            dosage_form="capsule",
            strength="500mg",
            unit_type="capsule",
            unit_cost=Decimal("10.00"),
            reorder_lead_time_days=7,
        )
        self.med_b1 = Medicine(
            organization_id=self.org_b.id,
            name="Ceftriaxone 1g",
            generic_name="Ceftriaxone",
            dosage_form="injection",
            strength="1g",
            unit_type="vial",
            unit_cost=Decimal("55.00"),
            reorder_lead_time_days=5,
        )
        db.session.add_all([self.med_a1, self.med_a2, self.med_b1])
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

    def _add_sale(
        self,
        org_id,
        med_id,
        quantity,
        days_ago,
        record_type="pharmacy_sale",
    ):
        notes = (
            "Write-off damage"
            if record_type == "adjustment_writeoff"
            else None
        )
        record = SalesRecord(
            organization_id=org_id,
            medicine_id=med_id,
            record_type=record_type,
            quantity=quantity,
            record_date=self.today - timedelta(days=days_ago),
            notes=notes,
        )
        db.session.add(record)
        return record

    def _add_batch(
        self,
        org_id,
        med_id,
        batch_number,
        qty_remaining,
        status="active",
        days_to_expiry=120,
    ):
        batch = InventoryBatch(
            organization_id=org_id,
            medicine_id=med_id,
            batch_number=batch_number,
            quantity_received=max(qty_remaining, 1),
            quantity_remaining=qty_remaining,
            expiry_date=self.today + timedelta(days=days_to_expiry),
            status=status,
        )
        db.session.add(batch)
        return batch

    def test_01_moving_average_calculation_and_writeoff_exclusion(self):
        # 14 days of constant consumption: alternating pharmacy_sale and ward usage.
        for days_ago in range(14):
            rtype = "pharmacy_sale" if days_ago % 2 == 0 else "hospital_ward_usage"
            self._add_sale(self.org_a.id, self.med_a1.id, 10, days_ago, record_type=rtype)

        # Write-offs must be excluded from demand calculation.
        self._add_sale(
            self.org_a.id,
            self.med_a1.id,
            500,
            days_ago=2,
            record_type="adjustment_writeoff",
        )
        db.session.commit()

        result = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            as_of_date=self.today,
            persist=False,
        )

        self.assertEqual(result["predicted_daily_demand"], 10.0)
        self.assertEqual(result["predicted_total_demand"], 300.0)
        self.assertEqual(result["safety_stock"], 0.0)
        self.assertTrue(result["has_sufficient_history"])

    def test_02_missing_calendar_days_zero_filled(self):
        # 14-day span: sales only on day 0 (today) and day 13 (13 days ago): 70 + 70 = 140.
        self._add_sale(self.org_a.id, self.med_a1.id, 70, days_ago=13)
        self._add_sale(self.org_a.id, self.med_a1.id, 70, days_ago=0)
        db.session.commit()

        series = build_daily_demand_series(
            self.org_a.id, self.med_a1.id, as_of_date=self.today
        )
        self.assertEqual(len(series), 14)
        self.assertEqual(float(series.iloc[1]), 0.0)
        self.assertEqual(round(float(series.mean()), 2), 10.0)

        result = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            as_of_date=self.today,
            persist=False,
        )
        self.assertEqual(result["predicted_daily_demand"], 10.0)
        self.assertEqual(result["history_days"], 14)
        historical_points = [
            pt for pt in result["chart_series"] if pt["type"] == "historical"
        ]
        self.assertEqual(len(historical_points), 14)
        self.assertEqual(historical_points[1]["actual_demand"], 0.0)

    def test_03_safety_stock_reorder_point_and_suggested_order(self):
        # 14 days alternating 10 and 20 -> mean = 15, std (ddof=0) = 5.
        for days_ago in range(14):
            qty = 10 if days_ago % 2 == 0 else 20
            self._add_sale(self.org_a.id, self.med_a1.id, qty, days_ago=days_ago)

        # Active stock 50, expired stock 500 (must not count as active stock).
        self._add_batch(self.org_a.id, self.med_a1.id, "ACT-1", 50, status="active")
        self._add_batch(self.org_a.id, self.med_a1.id, "EXP-1", 500, status="expired")
        db.session.commit()

        result = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            window_days=14,
            as_of_date=self.today,
            persist=False,
        )

        expected_safety = round(1.65 * 5.0 * math.sqrt(4), 2)  # 16.50
        expected_rop = round((15.0 * 4) + expected_safety, 2)  # 76.50
        expected_target = round(450.0 + expected_safety, 2)  # 466.50
        expected_order = round(expected_target - 50, 2)  # 416.50

        self.assertEqual(result["current_active_stock"], 50)
        self.assertEqual(result["predicted_daily_demand"], 15.0)
        self.assertEqual(result["predicted_total_demand"], 450.0)
        self.assertEqual(result["safety_stock"], expected_safety)
        self.assertEqual(result["reorder_point"], expected_rop)
        self.assertEqual(result["recommended_stock_target"], expected_target)
        self.assertEqual(result["suggested_order_quantity"], expected_order)
        self.assertIn(str(expected_order), result["recommendation"])

        # Boundary: active stock exactly equal to reorder_point (60 when std=0)
        # must still trigger suggested_order_quantity = target - current_active_stock.
        act_batch = InventoryBatch.query.filter_by(batch_number="ACT-1").one()
        act_batch.quantity_remaining = 76
        db.session.commit()

        below_eq_rop = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            window_days=14,
            as_of_date=self.today,
            persist=False,
        )
        self.assertLessEqual(below_eq_rop["current_active_stock"], below_eq_rop["reorder_point"])
        self.assertEqual(
            below_eq_rop["suggested_order_quantity"],
            round(expected_target - 76, 2),
        )
        self.assertIn(
            str(below_eq_rop["suggested_order_quantity"]),
            below_eq_rop["recommendation"],
        )

        # When active stock is above reorder point (even if below target),
        # suggested_order_quantity must be 0.
        act_batch.quantity_remaining = 100  # > reorder_point (76.50), < target (466.50)
        db.session.commit()

        above_rop = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            window_days=14,
            as_of_date=self.today,
            persist=True,
            commit=True,
        )
        self.assertEqual(above_rop["suggested_order_quantity"], 0.0)
        self.assertIn("above the reorder point", above_rop["recommendation"])

        fetched = self.client.get(
            f"/api/v1/forecast/{self.med_a1.id}",
            headers=self._headers(self.org_a.id),
        )
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.get_json()["data"]["suggested_order_quantity"], 0.0)

    def test_04_overstock_detection_and_non_negative_order(self):
        for days_ago in range(14):
            self._add_sale(self.org_a.id, self.med_a1.id, 10, days_ago=days_ago)

        # predicted_30_day_demand = 300 -> overstock_threshold = 450.
        self._add_batch(self.org_a.id, self.med_a1.id, "OVR-1", 460, status="active")
        db.session.commit()

        overstocked = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            as_of_date=self.today,
            persist=False,
        )
        self.assertEqual(overstocked["overstock_threshold"], 450.0)
        self.assertTrue(overstocked["is_overstocked"])
        self.assertEqual(overstocked["suggested_order_quantity"], 0.0)

        # Exactly at threshold (450) should NOT be flagged overstocked (> threshold).
        batch = InventoryBatch.query.filter_by(batch_number="OVR-1").one()
        batch.quantity_remaining = 450
        db.session.commit()

        at_threshold = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            as_of_date=self.today,
            persist=False,
        )
        self.assertFalse(at_threshold["is_overstocked"])

    def test_05_forecast_persistence_and_get_endpoint(self):
        for days_ago in range(28):
            self._add_sale(
                self.org_a.id,
                self.med_a1.id,
                10 + (days_ago % 5),
                days_ago=days_ago,
            )
        self._add_batch(self.org_a.id, self.med_a1.id, "PER-1", 120, status="active")
        db.session.commit()

        gen_res = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._headers(self.org_a.id),
            json={
                "medicine_id": str(self.med_a1.id),
                "horizon_days": 30,
                "window_days": 14,
            },
        )
        self.assertEqual(gen_res.status_code, 201)
        gen_payload = gen_res.get_json()
        self.assertEqual(gen_payload["status"], "success")
        data = gen_payload["data"]

        self.assertEqual(Forecast.query.count(), 1)
        persisted = Forecast.query.one()
        self.assertEqual(str(persisted.id), data["id"])
        self.assertIsNotNone(data["evaluation"])
        self.assertIn("mae", data["evaluation"])
        self.assertIn("rmse", data["evaluation"])
        self.assertIn("benchmarks", data["evaluation"])
        self.assertIn("7_day_moving_average", data["evaluation"]["benchmarks"])
        self.assertIn("ridge_regression", data["evaluation"]["benchmarks"])
        self.assertTrue(len(data["chart_series"]) > 30)
        self.assertIn("estimate", data["disclaimer"].lower())

        fetch_res = self.client.get(
            f"/api/v1/forecast/{self.med_a1.id}",
            headers=self._headers(self.org_a.id),
        )
        self.assertEqual(fetch_res.status_code, 200)
        fetch_data = fetch_res.get_json()["data"]
        self.assertEqual(fetch_data["id"], data["id"])
        self.assertEqual(
            fetch_data["predicted_total_demand"], data["predicted_total_demand"]
        )
        self.assertEqual(fetch_data["evaluation"]["mae"], data["evaluation"]["mae"])

    def test_06_organization_isolation(self):
        for days_ago in range(14):
            self._add_sale(self.org_a.id, self.med_a1.id, 12, days_ago=days_ago)
        db.session.commit()

        res_a = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._headers(self.org_a.id),
            json={"medicine_id": str(self.med_a1.id)},
        )
        self.assertEqual(res_a.status_code, 201)

        # Org B cannot generate or fetch forecast for Org A's medicine.
        res_b_gen = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._headers(self.org_b.id),
            json={"medicine_id": str(self.med_a1.id)},
        )
        self.assertEqual(res_b_gen.status_code, 404)

        res_b_get = self.client.get(
            f"/api/v1/forecast/{self.med_a1.id}",
            headers=self._headers(self.org_b.id),
        )
        self.assertEqual(res_b_get.status_code, 404)

    def test_07_invalid_medicine_ids_headers_and_params(self):
        # Unauthenticated requests must be rejected with 401
        self.assertEqual(
            self.client.post("/api/v1/forecast/generate", json={}).status_code,
            401,
        )
        self.assertEqual(
            self.client.get(f"/api/v1/forecast/{self.med_a1.id}").status_code,
            401,
        )

        # Missing/invalid organization header (authenticated)
        self.assertEqual(
            self.client.post(
                "/api/v1/forecast/generate",
                headers=self._auth_headers(),
                json={},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/forecast/{self.med_a1.id}",
                headers=self._auth_headers(),
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/forecast/{self.med_a1.id}",
                headers={**self._auth_headers(), "X-Organization-Id": "not-a-uuid"},
            ).status_code,
            400,
        )

        # Invalid or unknown medicine_id
        self.assertEqual(
            self.client.post(
                "/api/v1/forecast/generate",
                headers=self._headers(self.org_a.id),
                json={"medicine_id": "invalid-uuid"},
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/forecast/generate",
                headers=self._headers(self.org_a.id),
                json={"medicine_id": str(uuid.uuid4())},
            ).status_code,
            404,
        )
        self.assertEqual(
            self.client.get(
                "/api/v1/forecast/invalid-uuid",
                headers=self._headers(self.org_a.id),
            ).status_code,
            400,
        )
        self.assertEqual(
            self.client.get(
                f"/api/v1/forecast/{uuid.uuid4()}",
                headers=self._headers(self.org_a.id),
            ).status_code,
            404,
        )

        # Invalid horizon_days / window_days
        for bad_payload in [
            {"horizon_days": 0},
            {"horizon_days": -5},
            {"horizon_days": True},
            {"window_days": 0},
            {"window_days": "abc"},
        ]:
            res = self.client.post(
                "/api/v1/forecast/generate",
                headers=self._headers(self.org_a.id),
                json=bad_payload,
            )
            self.assertEqual(res.status_code, 400)

    def test_08_insufficient_historical_data_handled_safely(self):
        # Zero historical sales records for med_a2.
        self._add_batch(self.org_a.id, self.med_a2.id, "COLD-1", 100, status="active")
        db.session.commit()

        res = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._headers(self.org_a.id),
            json={"medicine_id": str(self.med_a2.id)},
        )
        self.assertEqual(res.status_code, 201)
        data = res.get_json()["data"]

        self.assertEqual(data["predicted_daily_demand"], 0.0)
        self.assertEqual(data["predicted_total_demand"], 0.0)
        self.assertEqual(data["safety_stock"], 0.0)
        self.assertFalse(data["is_overstocked"])
        self.assertFalse(data["has_sufficient_history"])
        self.assertIsNone(data["evaluation"])
        self.assertEqual(data["chart_series"], [])
        self.assertIn("insufficient", data["recommendation"].lower())

        persisted = Forecast.query.filter_by(medicine_id=self.med_a2.id).one()
        self.assertIsNone(persisted.mae_score)
        self.assertIsNone(persisted.rmse_score)

    def test_09_missing_forecast_returns_404(self):
        res = self.client.get(
            f"/api/v1/forecast/{self.med_a1.id}",
            headers=self._headers(self.org_a.id),
        )
        self.assertEqual(res.status_code, 404)
        self.assertEqual(res.get_json()["status"], "error")

    def test_10_generate_forecasts_for_all_medicines_in_org(self):
        for days_ago in range(14):
            self._add_sale(self.org_a.id, self.med_a1.id, 8, days_ago=days_ago)
            self._add_sale(self.org_b.id, self.med_b1.id, 5, days_ago=days_ago)
        db.session.commit()

        res = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._headers(self.org_a.id),
            json={"horizon_days": 30, "window_days": 14},
        )
        self.assertEqual(res.status_code, 201)
        payload = res.get_json()
        self.assertEqual(payload["status"], "success")
        self.assertEqual(payload["generated_count"], 2)
        self.assertEqual(len(payload["data"]), 2)

        org_a_forecasts = Forecast.query.filter_by(organization_id=self.org_a.id).all()
        org_b_forecasts = Forecast.query.filter_by(organization_id=self.org_b.id).all()
        self.assertEqual(len(org_a_forecasts), 2)
        self.assertEqual(len(org_b_forecasts), 0)

    def test_11_exact_reorder_point_boundary(self):
        # Constant 10/day with lead_time=4 => safety_stock=0, reorder_point=40, target=300.
        for days_ago in range(14):
            self._add_sale(self.org_a.id, self.med_a1.id, 10, days_ago=days_ago)

        batch = self._add_batch(
            self.org_a.id, self.med_a1.id, "BND-1", 40, status="active"
        )
        db.session.commit()

        at_rop = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            window_days=14,
            as_of_date=self.today,
            persist=False,
        )
        self.assertEqual(at_rop["reorder_point"], 40.0)
        self.assertEqual(at_rop["suggested_order_quantity"], 260.0)
        self.assertIn("260.0", at_rop["recommendation"])

        batch.quantity_remaining = 41
        db.session.commit()

        just_above_rop = generate_forecast(
            organization_id=self.org_a.id,
            medicine_id=self.med_a1.id,
            horizon_days=30,
            window_days=14,
            as_of_date=self.today,
            persist=False,
        )
        self.assertEqual(just_above_rop["suggested_order_quantity"], 0.0)
        self.assertIn("No immediate order is required", just_above_rop["recommendation"])


if __name__ == "__main__":
    unittest.main()
