"""Comprehensive tests for Auth, Multi-Tenant Orgs/Stores, RBAC, and Security."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import unittest
import uuid

from cryptography.hazmat.primitives.asymmetric import rsa
import jwt
from sqlalchemy.ext.compiler import compiles
from sqlalchemy.sql.elements import TextClause

from app import create_app
from app.extensions import db
from app.models import (
    AuditLog,
    Invitation,
    Medicine,
    Organization,
    OrganizationMember,
    Profile,
    Store,
    StoreMembership,
)
from app.services.cache import read_cache
from app.services.security import rate_limiter


@compiles(TextClause, "sqlite")
def _compile_text_for_sqlite(element, compiler, **kw):
    if element.text.strip().upper() == "NOW()":
        return "CURRENT_TIMESTAMP"
    return element.text


class AuthMultiTenantSecurityTestCase(unittest.TestCase):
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
        db.create_all()
        rate_limiter.reset()

    def tearDown(self):
        db.session.remove()
        db.drop_all()
        self.ctx.pop()
        rate_limiter.reset()

    def _mint_jwt(
        self,
        user_id: uuid.UUID,
        email: str,
        *,
        full_name: str = "Test User",
        exp_delta: timedelta = timedelta(hours=1),
        aud: str = "authenticated",
        iss: str = "https://test.supabase.co/auth/v1",
        secret: str | None = None,
    ) -> str:
        now = datetime.now(timezone.utc)
        return jwt.encode(
            {
                "sub": str(user_id),
                "email": email,
                "aud": aud,
                "iss": iss,
                "iat": int(now.timestamp()),
                "exp": int((now + exp_delta).timestamp()),
                "user_metadata": {"full_name": full_name},
            },
            secret or self.jwt_secret,
            algorithm="HS256",
        )

    def _auth_headers(self, token: str, org_id=None, store_id=None) -> dict[str, str]:
        headers = {"Authorization": f"Bearer {token}"}
        if org_id is not None:
            headers["X-Organization-Id"] = str(org_id)
        if store_id is not None:
            headers["X-Store-Id"] = str(store_id)
        return headers

    def _register_single_pharmacy(self, user_id: uuid.UUID, email: str, store_name: str):
        token = self._mint_jwt(user_id, email, full_name="Owner One")
        res = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token),
            json={
                "registration_mode": "single_pharmacy",
                "owner_name": "Owner One",
                "phone": "+91 98765 43210",
                "store": {
                    "store_name": store_name,
                    "address_line1": "42 MG Road",
                    "city": "Bengaluru",
                    "state": "Karnataka",
                    "pin_code": "560001",
                    "gstin": "29ABCDE1234F1Z5",
                    "license_number": "KA-BLR-1001",
                },
            },
        )
        return token, res

    # ------------------------------------------------------------------
    # 1. Authentication & JWT Security Tests
    # ------------------------------------------------------------------
    def test_01_jwt_rejection_cases(self):
        uid = uuid.uuid4()

        # Missing Authorization header
        self.assertEqual(self.client.get("/api/v1/auth/me").status_code, 401)

        # Invalid signature
        bad_sig = self._mint_jwt(uid, "a@test.com", secret="wrong-secret-key-32-bytes-12345")
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers=self._auth_headers(bad_sig)).status_code,
            401,
        )

        # Expired token
        expired = self._mint_jwt(uid, "a@test.com", exp_delta=timedelta(minutes=-5))
        res_exp = self.client.get("/api/v1/auth/me", headers=self._auth_headers(expired))
        self.assertEqual(res_exp.status_code, 401)
        self.assertIn("expired", res_exp.get_json()["message"].lower())

        # Wrong audience
        bad_aud = self._mint_jwt(uid, "a@test.com", aud="anon")
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers=self._auth_headers(bad_aud)).status_code,
            401,
        )

        # Wrong issuer
        bad_iss = self._mint_jwt(uid, "a@test.com", iss="https://evil.example.com/auth/v1")
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers=self._auth_headers(bad_iss)).status_code,
            401,
        )

        # alg=none token rejected
        unsigned = jwt.encode(
            {"sub": str(uid), "aud": "authenticated", "exp": 9999999999},
            key="",
            algorithm="none",
        )
        self.assertEqual(
            self.client.get("/api/v1/auth/me", headers=self._auth_headers(unsigned)).status_code,
            401,
        )

    def test_02_rs256_public_key_jwt_verification(self):
        private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        public_key = private_key.public_key()
        self.app.config["SUPABASE_JWT_PUBLIC_KEY"] = public_key

        uid = uuid.uuid4()
        now = datetime.now(timezone.utc)
        rs_token = jwt.encode(
            {
                "sub": str(uid),
                "email": "rs256@medicycle.test",
                "aud": "authenticated",
                "iss": "https://test.supabase.co/auth/v1",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            private_key,
            algorithm="RS256",
        )
        res = self.client.get("/api/v1/auth/me", headers=self._auth_headers(rs_token))
        self.assertEqual(res.status_code, 200)
        self.assertEqual(res.get_json()["data"]["user"]["email"], "rs256@medicycle.test")

    # ------------------------------------------------------------------
    # 2. Single-Pharmacy & Multi-Store Registration + Switching
    # ------------------------------------------------------------------
    def test_03_single_pharmacy_registration_and_security_headers(self):
        uid = uuid.uuid4()
        token, res = self._register_single_pharmacy(uid, "single@pharmacy.com", "CareWell Pharmacy")
        self.assertEqual(res.status_code, 201)
        self.assertEqual(res.headers.get("X-Content-Type-Options"), "nosniff")
        self.assertEqual(res.headers.get("X-Frame-Options"), "DENY")
        self.assertIn("no-store", res.headers.get("Cache-Control", ""))

        data = res.get_json()["data"]
        self.assertFalse(data["needs_onboarding"])
        self.assertEqual(len(data["organizations"]), 1)
        org = data["organizations"][0]
        self.assertEqual(org["registration_mode"], "single_pharmacy")
        self.assertEqual(org["role"], "owner")
        self.assertEqual(len(org["stores"]), 1)
        self.assertEqual(org["stores"][0]["name"], "CareWell Pharmacy")
        self.assertTrue(org["stores"][0]["is_primary"])

        # Audit log recorded
        audit = AuditLog.query.filter_by(organization_id=uuid.UUID(org["id"])).first()
        self.assertIsNotNone(audit)
        self.assertEqual(audit.action, "auth.register_workspace")

    def test_04_multi_store_registration_store_management_and_scoping(self):
        uid = uuid.uuid4()
        token = self._mint_jwt(uid, "chain@medicycle.test", full_name="Chain Owner")

        reg_res = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token),
            json={
                "registration_mode": "multi_store",
                "owner_name": "Chain Owner",
                "phone": "+91 98111 22334",
                "organization_name": "Apex Health Group",
                "org_type": "pharmacy_chain",
                "store": {
                    "store_name": "Apex Indiranagar",
                    "store_type": "retail_pharmacy",
                    "address_line1": "100 Feet Road",
                    "city": "Bengaluru",
                    "state": "Karnataka",
                    "pin_code": "560038",
                },
            },
        )
        self.assertEqual(reg_res.status_code, 201)
        org = reg_res.get_json()["data"]["organizations"][0]
        org_id = org["id"]
        store_1_id = org["stores"][0]["id"]

        # Add second store
        add_store_res = self.client.post(
            "/api/v1/stores",
            headers=self._auth_headers(token, org_id),
            json={
                "name": "Apex Koramangala",
                "store_code": "KRM-02",
                "store_type": "retail_pharmacy",
                "address_line1": "80 Feet Road",
                "city": "Bengaluru",
                "state": "Karnataka",
                "pin_code": "560034",
            },
        )
        self.assertEqual(add_store_res.status_code, 201)
        store_2_id = add_store_res.get_json()["data"]["id"]

        # Create medicine in Store 1 only
        med_res = self.client.post(
            "/api/v1/medicines",
            headers=self._auth_headers(token, org_id, store_1_id),
            json={
                "name": "Atorvastatin 20mg",
                "generic_name": "Atorvastatin",
                "dosage_form": "tablet",
                "strength": "20mg",
                "unit_cost": 12.50,
            },
        )
        self.assertEqual(med_res.status_code, 201)
        med_1_id = med_res.get_json()["data"]["id"]

        # Store 1 sees it; Store 2 does NOT
        list_s1 = self.client.get(
            "/api/v1/medicines",
            headers=self._auth_headers(token, org_id, store_1_id),
        )
        list_s2 = self.client.get(
            "/api/v1/medicines",
            headers=self._auth_headers(token, org_id, store_2_id),
        )
        self.assertEqual(list_s1.get_json()["count"], 1)
        self.assertEqual(list_s2.get_json()["count"], 0)

        # Store 2 cannot create batch referencing Store 1 medicine
        bad_batch = self.client.post(
            "/api/v1/batches",
            headers=self._auth_headers(token, org_id, store_2_id),
            json={
                "medicine_id": med_1_id,
                "batch_number": "CROSS-STORE-01",
                "quantity_received": 20,
                "expiry_date": (date.today() + timedelta(days=90)).isoformat(),
            },
        )
        self.assertEqual(bad_batch.status_code, 404)

        # Deactivate Store 2 succeeds, cannot deactivate last active Store 1
        deact_2 = self.client.put(
            f"/api/v1/stores/{store_2_id}",
            headers=self._auth_headers(token, org_id),
            json={"is_active": False},
        )
        self.assertEqual(deact_2.status_code, 200)
        self.assertFalse(deact_2.get_json()["data"]["is_active"])

        deact_1 = self.client.put(
            f"/api/v1/stores/{store_1_id}",
            headers=self._auth_headers(token, org_id),
            json={"is_active": False},
        )
        self.assertEqual(deact_1.status_code, 400)

    # ------------------------------------------------------------------
    # 3. Cross-Tenant Isolation, Store Permissions & RBAC
    # ------------------------------------------------------------------
    def test_05_cross_tenant_isolation_and_rbac_enforcement(self):
        user_a_id = uuid.uuid4()
        user_b_id = uuid.uuid4()
        token_a, res_a = self._register_single_pharmacy(user_a_id, "usera@org.com", "Org A Pharmacy")
        token_b, res_b = self._register_single_pharmacy(user_b_id, "userb@org.com", "Org B Pharmacy")

        org_a_id = res_a.get_json()["data"]["organizations"][0]["id"]
        store_a_id = res_a.get_json()["data"]["organizations"][0]["stores"][0]["id"]
        org_b_id = res_b.get_json()["data"]["organizations"][0]["id"]

        # User A cannot access Org B (403)
        cross_res = self.client.get(
            "/api/v1/medicines",
            headers=self._auth_headers(token_a, org_b_id),
        )
        self.assertEqual(cross_res.status_code, 403)

        # Upgrade Org A explicitly to multi_store, add second store, and invite a store-restricted Staff member
        upgrade_res = self.client.put(
            f"/api/v1/organizations/{org_a_id}",
            headers=self._auth_headers(token_a, org_a_id),
            json={"registration_mode": "multi_store"},
        )
        self.assertEqual(upgrade_res.status_code, 200)
        self.assertTrue(upgrade_res.get_json()["data"]["is_multi_store"])

        s2_res = self.client.post(
            "/api/v1/stores",
            headers=self._auth_headers(token_a, org_a_id),
            json={
                "name": "Org A Branch 2",
                "address_line1": "12 Park St",
                "city": "Bengaluru",
                "state": "Karnataka",
                "pin_code": "560002",
            },
        )
        self.assertEqual(s2_res.status_code, 201)
        store_a2_id = s2_res.get_json()["data"]["id"]

        staff_id = uuid.uuid4()
        staff_email = "staff@orga.com"
        staff_token = self._mint_jwt(staff_id, staff_email, full_name="Staff User")

        inv_res = self.client.post(
            "/api/v1/team/invitations",
            headers=self._auth_headers(token_a, org_a_id),
            json={
                "email": staff_email,
                "role": "staff",
                "all_stores_access": False,
                "store_id": store_a_id,
            },
        )
        self.assertEqual(inv_res.status_code, 201)
        raw_invite_token = inv_res.get_json()["data"]["invite_token"]

        # Wrong email cannot accept invitation
        wrong_accept = self.client.post(
            "/api/v1/team/invitations/accept",
            headers=self._auth_headers(token_b),
            json={"token": raw_invite_token},
        )
        self.assertEqual(wrong_accept.status_code, 403)

        # Correct staff user accepts invitation
        accept_res = self.client.post(
            "/api/v1/team/invitations/accept",
            headers=self._auth_headers(staff_token),
            json={"token": raw_invite_token},
        )
        self.assertEqual(accept_res.status_code, 200)

        # Staff can access authorized Store 1, but gets 403 on unauthorized Store 2
        self.assertEqual(
            self.client.get(
                "/api/v1/batches",
                headers=self._auth_headers(staff_token, org_a_id, store_a_id),
            ).status_code,
            200,
        )
        self.assertEqual(
            self.client.get(
                "/api/v1/batches",
                headers=self._auth_headers(staff_token, org_a_id, store_a2_id),
            ).status_code,
            403,
        )

        # Staff cannot perform owner/admin/pharmacist-only operations
        self.assertEqual(
            self.client.put(
                f"/api/v1/organizations/{org_a_id}",
                headers=self._auth_headers(staff_token),
                json={"name": "Hijacked Name"},
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/stores",
                headers=self._auth_headers(staff_token, org_a_id),
                json={
                    "name": "Unauthorized Store",
                    "address_line1": "1 Road",
                    "city": "City",
                    "state": "State",
                    "pin_code": "560001",
                },
            ).status_code,
            403,
        )
        self.assertEqual(
            self.client.post(
                "/api/v1/medicines",
                headers=self._auth_headers(staff_token, org_a_id, store_a_id),
                json={
                    "name": "Ibuprofen 400mg",
                    "generic_name": "Ibuprofen",
                    "dosage_form": "tablet",
                    "strength": "400mg",
                },
            ).status_code,
            403,
        )

        # Owner creates medicine & batch; Staff cannot set quarantine status (403)
        med_res = self.client.post(
            "/api/v1/medicines",
            headers=self._auth_headers(token_a, org_a_id, store_a_id),
            json={
                "name": "Metformin 500mg",
                "generic_name": "Metformin",
                "dosage_form": "tablet",
                "strength": "500mg",
                "unit_cost": 5.0,
            },
        )
        med_id = med_res.get_json()["data"]["id"]

        batch_res = self.client.post(
            "/api/v1/batches",
            headers=self._auth_headers(token_a, org_a_id, store_a_id),
            json={
                "medicine_id": med_id,
                "batch_number": "MET-01",
                "quantity_received": 100,
                "expiry_date": (date.today() + timedelta(days=45)).isoformat(),
            },
        )
        self.assertEqual(batch_res.status_code, 201)
        batch_id = batch_res.get_json()["data"]["id"]

        quarantine_attempt = self.client.put(
            f"/api/v1/batches/{batch_id}",
            headers=self._auth_headers(staff_token, org_a_id, store_a_id),
            json={"status": "quarantined"},
        )
        self.assertEqual(quarantine_attempt.status_code, 403)

    # ------------------------------------------------------------------
    # 4. Core Flow: Sales Deduction, Risk Resolution, Forecast, & Owner Guard
    # ------------------------------------------------------------------
    def test_06_sales_deduction_risk_resolution_forecast_and_owner_protection(self):
        uid = uuid.uuid4()
        token, reg_res = self._register_single_pharmacy(uid, "ops@pharmacy.com", "Ops Pharmacy")
        org = reg_res.get_json()["data"]["organizations"][0]
        org_id = org["id"]
        store_id = org["stores"][0]["id"]

        # Owner cannot remove or demote themselves if they are the last owner
        members = self.client.get(
            "/api/v1/team/members",
            headers=self._auth_headers(token, org_id),
        ).get_json()["data"]
        owner_member_id = members[0]["id"]
        demote_res = self.client.put(
            f"/api/v1/team/members/{owner_member_id}",
            headers=self._auth_headers(token, org_id),
            json={"role": "viewer"},
        )
        self.assertEqual(demote_res.status_code, 400)

        # Create medicine + batch
        med = self.client.post(
            "/api/v1/medicines",
            headers=self._auth_headers(token, org_id, store_id),
            json={
                "name": "Azithromycin 500mg",
                "generic_name": "Azithromycin",
                "dosage_form": "tablet",
                "strength": "500mg",
                "unit_cost": 20.0,
            },
        ).get_json()["data"]

        batch = self.client.post(
            "/api/v1/batches",
            headers=self._auth_headers(token, org_id, store_id),
            json={
                "medicine_id": med["id"],
                "batch_number": "AZ-101",
                "quantity_received": 50,
                "expiry_date": (date.today() + timedelta(days=20)).isoformat(),
            },
        ).get_json()["data"]

        # Record a sale of 10 units -> batch quantity_remaining becomes 40
        sale_res = self.client.post(
            "/api/v1/sales",
            headers=self._auth_headers(token, org_id, store_id),
            json={
                "medicine_id": med["id"],
                "batch_id": batch["id"],
                "record_type": "pharmacy_sale",
                "quantity": 10,
                "record_date": date.today().isoformat(),
            },
        )
        self.assertEqual(sale_res.status_code, 201)

        batches_after = self.client.get(
            "/api/v1/batches",
            headers=self._auth_headers(token, org_id, store_id),
        ).get_json()["data"]
        self.assertEqual(batches_after[0]["quantity_remaining"], 40)

        # Generate forecast scoped to store
        fc_res = self.client.post(
            "/api/v1/forecast/generate",
            headers=self._auth_headers(token, org_id, store_id),
            json={"medicine_id": med["id"], "horizon_days": 30, "window_days": 14},
        )
        self.assertEqual(fc_res.status_code, 201)
        self.assertEqual(fc_res.get_json()["data"]["current_active_stock"], 40)

        # Quarantine batch -> subsequent sale must be blocked (400 SAFETY_BLOCK)
        self.client.put(
            f"/api/v1/batches/{batch['id']}",
            headers=self._auth_headers(token, org_id, store_id),
            json={"status": "quarantined"},
        )
        blocked_sale = self.client.post(
            "/api/v1/sales",
            headers=self._auth_headers(token, org_id, store_id),
            json={
                "medicine_id": med["id"],
                "batch_id": batch["id"],
                "record_type": "pharmacy_sale",
                "quantity": 5,
            },
        )
        self.assertEqual(blocked_sale.status_code, 400)

        # Resolve risk alert
        alerts = self.client.get(
            "/api/v1/risk/alerts",
            headers=self._auth_headers(token, org_id, store_id),
        ).get_json()["data"]
        self.assertEqual(len(alerts), 1)

        # Dashboard combined summary returns counts & top alerts in one call
        dash_res = self.client.get(
            "/api/v1/dashboard/summary",
            headers=self._auth_headers(token, org_id, store_id),
        )
        self.assertEqual(dash_res.status_code, 200)
        dash_data = dash_res.get_json()["data"]
        self.assertEqual(dash_data["medicine_count"], 1)
        self.assertEqual(dash_data["batch_count"], 1)
        self.assertEqual(dash_data["risk_summary"]["total_alerts"], 1)
        self.assertEqual(len(dash_data["top_alerts"]), 1)

        res_resolve = self.client.patch(
            f"/api/v1/risk/alerts/{alerts[0]['id']}/resolve",
            headers=self._auth_headers(token, org_id, store_id),
            json={"is_resolved": True},
        )
        self.assertEqual(res_resolve.status_code, 200)
        self.assertTrue(res_resolve.get_json()["data"]["is_resolved"])

    def test_07_rate_limiter_enforces_429(self):
        self.app.config["RATELIMIT_ENABLED"] = True
        rate_limiter.reset()
        uid = uuid.uuid4()
        token = self._mint_jwt(uid, "rl@test.com")
        for _ in range(15):
            r = self.client.post(
                "/api/v1/onboarding/register",
                headers=self._auth_headers(token),
                json={},
            )
            self.assertNotEqual(r.status_code, 429)
        limited = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token),
            json={},
        )
        self.assertEqual(limited.status_code, 429)
        self.assertIn("Retry-After", limited.headers)

    def test_08_tenant_read_cache_isolation_and_mutation_invalidation(self):
        self.app.config["FORCE_READ_CACHE_IN_TESTS"] = True
        read_cache.clear()
        try:
            uid_a = uuid.uuid4()
            uid_b = uuid.uuid4()
            token_a, res_a = self._register_single_pharmacy(uid_a, "cache_a@org.com", "Cache Org A")
            token_b, res_b = self._register_single_pharmacy(uid_b, "cache_b@org.com", "Cache Org B")
            org_a = res_a.get_json()["data"]["organizations"][0]
            org_b = res_b.get_json()["data"]["organizations"][0]

            # Populate Org A cache with 0 medicines
            r1 = self.client.get(
                "/api/v1/medicines",
                headers=self._auth_headers(token_a, org_a["id"], org_a["stores"][0]["id"]),
            )
            self.assertEqual(r1.get_json()["count"], 0)

            # Mutate Org A -> cache must invalidate immediately
            post_res = self.client.post(
                "/api/v1/medicines",
                headers=self._auth_headers(token_a, org_a["id"], org_a["stores"][0]["id"]),
                json={
                    "name": "Cetirizine 10mg",
                    "generic_name": "Cetirizine",
                    "dosage_form": "tablet",
                    "strength": "10mg",
                    "unit_cost": 3.0,
                },
            )
            self.assertEqual(post_res.status_code, 201)

            r2 = self.client.get(
                "/api/v1/medicines",
                headers=self._auth_headers(token_a, org_a["id"], org_a["stores"][0]["id"]),
            )
            self.assertEqual(r2.get_json()["count"], 1)

            # Org B still sees 0 medicines (strict tenant cache key isolation)
            rb = self.client.get(
                "/api/v1/medicines",
                headers=self._auth_headers(token_b, org_b["id"], org_b["stores"][0]["id"]),
            )
            self.assertEqual(rb.get_json()["count"], 0)
        finally:
            self.app.config["FORCE_READ_CACHE_IN_TESTS"] = False
            read_cache.clear()

    def test_10_unique_emails_across_single_shop_orgs_and_stores(self):
        uid_1 = uuid.uuid4()
        uid_2 = uuid.uuid4()
        token_1 = self._mint_jwt(uid_1, "owner1@medicycle.test", full_name="Owner One")
        token_2 = self._mint_jwt(uid_2, "owner2@medicycle.test", full_name="Owner Two")

        # Register single shop with mixed-case email -> stored lowercase & unique
        reg_1 = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token_1),
            json={
                "registration_mode": "single_pharmacy",
                "owner_name": "Owner One",
                "phone": "+91 98111 11111",
                "contact_email": "UniqueShop@Pharmacy.COM",
                "store_name": "Unique Medico Shop",
                "address_line1": "10 Main Rd",
                "city": "Pune",
                "state": "Maharashtra",
                "pin_code": "411001",
            },
        )
        self.assertEqual(reg_1.status_code, 201)
        org_1 = reg_1.get_json()["data"]["organizations"][0]
        self.assertEqual(org_1["email"], "uniqueshop@pharmacy.com")
        self.assertEqual(org_1["stores"][0]["email"], "uniqueshop@pharmacy.com")
        self.assertTrue(org_1["is_single_pharmacy"])
        self.assertFalse(org_1["is_multi_store"])

        # Another user cannot reuse the single shop email (case-insensitive)
        dup_single = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token_2),
            json={
                "registration_mode": "single_pharmacy",
                "owner_name": "Owner Two",
                "phone": "+91 98222 22222",
                "contact_email": "uniqueshop@pharmacy.com",
                "store_name": "Copycat Pharmacy",
                "address_line1": "20 Main Rd",
                "city": "Pune",
                "state": "Maharashtra",
                "pin_code": "411002",
            },
        )
        self.assertEqual(dup_single.status_code, 409)

        # Register user 2 cleanly as multi-store org with separate HQ & Branch 1 emails
        reg_2 = self.client.post(
            "/api/v1/onboarding/register",
            headers=self._auth_headers(token_2),
            json={
                "registration_mode": "multi_store",
                "owner_name": "Owner Two",
                "phone": "+91 98222 22222",
                "contact_email": "HQ@MultiChain.com",
                "organization_name": "MultiChain Healthcare",
                "store": {
                    "store_name": "MultiChain Branch 1",
                    "store_email": "Branch1@MultiChain.com",
                    "address_line1": "25 Chain Rd",
                    "city": "Mumbai",
                    "state": "Maharashtra",
                    "pin_code": "400001",
                },
            },
        )
        self.assertEqual(reg_2.status_code, 201)
        org_2 = reg_2.get_json()["data"]["organizations"][0]
        self.assertEqual(org_2["email"], "hq@multichain.com")
        self.assertEqual(org_2["stores"][0]["email"], "branch1@multichain.com")
        self.assertTrue(org_2["is_multi_store"])

        # Duplicate store email in same org (or across orgs) is rejected (409)
        dup_branch = self.client.post(
            "/api/v1/stores",
            headers=self._auth_headers(token_2, org_2["id"]),
            json={
                "name": "MultiChain Branch 2",
                "email": "BRANCH1@multichain.com",
                "address_line1": "30 Chain Rd",
                "city": "Mumbai",
                "state": "Maharashtra",
                "pin_code": "400002",
            },
        )
        self.assertEqual(dup_branch.status_code, 409)
        self.assertEqual(dup_branch.get_json()["code"], "STORE_EMAIL_ALREADY_EXISTS")

        # Changing organization email on PUT /organizations/<id> is rejected (email immutable)
        dup_org_update = self.client.put(
            f"/api/v1/organizations/{org_2['id']}",
            headers=self._auth_headers(token_2, org_2["id"]),
            json={"email": "UNIQUESHOP@PHARMACY.COM"},
        )
        self.assertEqual(dup_org_update.status_code, 400)
        self.assertEqual(dup_org_update.get_json()["code"], "EMAIL_IMMUTABLE")

    def test_11_single_pharmacy_vs_multi_store_boundaries(self):
        uid = uuid.uuid4()
        token, reg_res = self._register_single_pharmacy(uid, "solo@shop.com", "Solo Shop")
        org = reg_res.get_json()["data"]["organizations"][0]
        org_id = org["id"]
        self.assertTrue(org["is_single_pharmacy"])

        # Single shop cannot add extra branch without upgrading to multi_store
        blocked = self.client.post(
            "/api/v1/stores",
            headers=self._auth_headers(token, org_id),
            json={
                "name": "Unauthorized Branch 2",
                "address_line1": "11 Side St",
                "city": "Delhi",
                "state": "Delhi",
                "pin_code": "110001",
            },
        )
        self.assertEqual(blocked.status_code, 403)
        self.assertEqual(blocked.get_json()["code"], "SINGLE_PHARMACY_LIMIT")

        # Upgrade to multi_store
        up = self.client.put(
            f"/api/v1/organizations/{org_id}",
            headers=self._auth_headers(token, org_id),
            json={"registration_mode": "multi_store"},
        )
        self.assertEqual(up.status_code, 200)
        self.assertTrue(up.get_json()["data"]["is_multi_store"])

        # Now adding Branch 2 succeeds
        allowed = self.client.post(
            "/api/v1/stores",
            headers=self._auth_headers(token, org_id),
            json={
                "name": "Authorized Branch 2",
                "email": "branch2@solo.com",
                "address_line1": "12 Side St",
                "city": "Delhi",
                "state": "Delhi",
                "pin_code": "110002",
            },
        )
        self.assertEqual(allowed.status_code, 201)

        # Downgrading back to single_pharmacy while 2 active branches exist is blocked (409)
        downgrade = self.client.put(
            f"/api/v1/organizations/{org_id}",
            headers=self._auth_headers(token, org_id),
            json={"registration_mode": "single_pharmacy"},
        )
        self.assertEqual(downgrade.status_code, 409)
        self.assertEqual(downgrade.get_json()["code"], "MULTI_STORE_HAS_BRANCHES")

    def test_12_strict_validation_phone_names_codes_and_immutable_email(self):
        uid = uuid.uuid4()
        token, reg_res = self._register_single_pharmacy(uid, "strict@shop.com", "Strict Pharmacy")
        org = reg_res.get_json()["data"]["organizations"][0]
        org_id = org["id"]
        store_id = org["stores"][0]["id"]

        # Upgrade to multi_store so branch creation tests also apply
        self.client.put(
            f"/api/v1/organizations/{org_id}",
            headers=self._auth_headers(token, org_id),
            json={"registration_mode": "multi_store"},
        )

        # 20-digit phone number must be rejected on profile and store
        bad_profile_phone = self.client.put(
            "/api/v1/auth/profile",
            headers=self._auth_headers(token),
            json={"phone": "+91 12345678901234567890"},
        )
        self.assertEqual(bad_profile_phone.status_code, 400)

        bad_store_phone = self.client.put(
            f"/api/v1/stores/{store_id}",
            headers=self._auth_headers(token, org_id),
            json={"phone": "98765432109876543210"},
        )
        self.assertEqual(bad_store_phone.status_code, 400)

        # International country code with exact 10 digits must succeed and normalize
        ok_phone = self.client.put(
            "/api/v1/auth/profile",
            headers=self._auth_headers(token),
            json={"phone": "+1 4155550199"},
        )
        self.assertEqual(ok_phone.status_code, 200)
        self.assertEqual(ok_phone.get_json()["data"]["user"]["phone"], "+1 4155550199")

        # Special characters in store name, store_code, or license_number must be rejected
        for field, value in (
            ("name", "Shop@123!"),
            ("store_code", "BLR@02#"),
            ("license_number", "DL#KA$2026!"),
        ):
            res = self.client.put(
                f"/api/v1/stores/{store_id}",
                headers=self._auth_headers(token, org_id),
                json={field: value},
            )
            self.assertEqual(res.status_code, 400, f"Expected 400 for {field}={value}")

        # Editing store email must be rejected while valid updates succeed
        bad_email = self.client.put(
            f"/api/v1/stores/{store_id}",
            headers=self._auth_headers(token, org_id),
            json={"email": "newemail@shop.com"},
        )
        self.assertEqual(bad_email.status_code, 400)
        self.assertEqual(bad_email.get_json()["code"], "EMAIL_IMMUTABLE")

        valid_update = self.client.put(
            f"/api/v1/stores/{store_id}",
            headers=self._auth_headers(token, org_id),
            json={
                "name": "Strict Med Store",
                "store_code": "str-01",
                "license_number": "dl-ka-2026/104",
                "phone": "+91 9876543210",
            },
        )
        self.assertEqual(valid_update.status_code, 200)
        updated_store = valid_update.get_json()["data"]
        self.assertEqual(updated_store["store_code"], "STR-01")
        self.assertEqual(updated_store["license_number"], "DL-KA-2026/104")
        self.assertEqual(updated_store["phone"], "+91 9876543210")


if __name__ == "__main__":
    unittest.main()
