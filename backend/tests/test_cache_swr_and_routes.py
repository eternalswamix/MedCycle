"""Tests for Stale-While-Revalidate (SWR) caching, invalidation, and cached GET routes."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
import time
import unittest
import uuid

import jwt

from app import create_app
from app.extensions import db
from app.models import Organization, OrganizationMember, Profile, Store
from app.services.cache import TenantTTLCache, read_cache


class TestTenantTTLCacheSWR(unittest.TestCase):
    def test_swr_serves_stale_while_refreshing_in_background(self):
        cache = TenantTTLCache()
        app = create_app({
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            "SQLALCHEMY_ENGINE_OPTIONS": {},
            "FORCE_READ_CACHE_IN_TESTS": True,
            "READ_CACHE_ENABLED": True,
        })
        calls = 0

        def loader():
            nonlocal calls
            calls += 1
            return {"count": calls}

        with app.app_context():
            first = cache.swr_fetch("k:org:1", loader, fresh_ttl=0.05, stale_ttl=5.0, app=app)
            self.assertEqual(first, {"count": 1})

            # Wait past fresh_ttl so entry becomes stale (but still within stale_ttl)
            time.sleep(0.08)
            stale_val = cache.swr_fetch("k:org:1", loader, fresh_ttl=5.0, stale_ttl=10.0, app=app)
            # Must return stale immediately without blocking for background reload
            self.assertEqual(stale_val, {"count": 1})

            # Wait briefly for background refresh thread to complete
            deadline = time.monotonic() + 2.0
            while time.monotonic() < deadline:
                status, refreshed = cache.get_swr("k:org:1")
                if status == "fresh" and refreshed == {"count": 2}:
                    break
                time.sleep(0.02)

            status, refreshed = cache.get_swr("k:org:1")
            self.assertEqual(status, "fresh")
            self.assertEqual(refreshed, {"count": 2})

    def test_invalidation_discards_stale_data(self):
        cache = TenantTTLCache()
        org_id = uuid.uuid4()
        key = f"stores:org:{org_id}:all_access"
        cache.set_swr(key, {"data": ["Store A"]}, fresh_ttl=60.0, stale_ttl=300.0)
        status, val = cache.get_swr(key)
        self.assertEqual(status, "fresh")
        self.assertEqual(val, {"data": ["Store A"]})

        cache.invalidate_substring(f"org:{org_id}")
        status_after, val_after = cache.get_swr(key)
        self.assertEqual(status_after, "miss")
        self.assertIsNone(val_after)


class TestCachedTenantGetRoutes(unittest.TestCase):
    def setUp(self):
        read_cache.clear()
        self.jwt_secret = "test-super-secret-jwt-token-min-32-bytes"
        self.app = create_app({
            "TESTING": True,
            "SQLALCHEMY_DATABASE_URI": "sqlite:///:memory:",
            "SQLALCHEMY_ENGINE_OPTIONS": {},
            "SUPABASE_JWT_SECRET": self.jwt_secret,
            "SUPABASE_URL": "https://test.supabase.co",
            "FORCE_READ_CACHE_IN_TESTS": True,
            "READ_CACHE_ENABLED": True,
            "RATELIMIT_ENABLED": False,
        })
        self.client = self.app.test_client()
        self.user_id = uuid.uuid4()
        self.org_id = uuid.uuid4()
        self.store_id = uuid.uuid4()

        with self.app.app_context():
            db.create_all()
            db.session.add(Profile(
                id=self.user_id,
                email="owner@medicycle.test",
                full_name="Test Owner",
                default_organization_id=self.org_id,
                default_store_id=self.store_id,
            ))
            db.session.add(Organization(
                id=self.org_id,
                name="FastCare Pharmacy",
                org_type="pharmacy",
                registration_mode="multi_store",
            ))
            db.session.add(Store(
                id=self.store_id,
                organization_id=self.org_id,
                name="Main Branch",
                store_type="retail_pharmacy",
                is_primary=True,
                is_active=True,
            ))
            db.session.add(OrganizationMember(
                organization_id=self.org_id,
                user_id=self.user_id,
                role="owner",
                all_stores_access=True,
                status="active",
            ))
            db.session.commit()

        now = datetime.now(timezone.utc)
        token = jwt.encode(
            {
                "sub": str(self.user_id),
                "email": "owner@medicycle.test",
                "aud": "authenticated",
                "iss": "https://test.supabase.co/auth/v1",
                "iat": int(now.timestamp()),
                "exp": int((now + timedelta(hours=1)).timestamp()),
            },
            self.jwt_secret,
            algorithm="HS256",
        )
        self.headers = {
            "Authorization": f"Bearer {token}",
            "X-Organization-Id": str(self.org_id),
            "X-Store-Id": str(self.store_id),
        }

    def tearDown(self):
        read_cache.clear()
        with self.app.app_context():
            db.session.remove()
            db.drop_all()

    def test_risk_summary_cache_does_not_collide_with_risk_alerts(self):
        res_summary = self.client.get("/api/v1/risk/summary", headers=self.headers)
        self.assertEqual(res_summary.status_code, 200)
        self.assertIn("counts", res_summary.get_json()["data"])

        res_alerts = self.client.get("/api/v1/risk/alerts", headers=self.headers)
        self.assertEqual(res_alerts.status_code, 200)
        alerts_body = res_alerts.get_json()
        self.assertIsInstance(alerts_body["data"], list)
        self.assertIn("count", alerts_body)

    def test_dashboard_stores_team_sales_audit_cached_and_invalidated(self):
        for path in (
            "/api/v1/dashboard/summary",
            "/api/v1/stores",
            "/api/v1/team/members",
            "/api/v1/team/invitations",
            "/api/v1/sales",
            "/api/v1/audit-logs",
            "/api/v1/organizations",
        ):
            res = self.client.get(path, headers=self.headers)
            self.assertEqual(res.status_code, 200, f"{path} failed: {res.get_data(as_text=True)}")

        # Create a second store and ensure cached /stores reflects the mutation immediately
        create_res = self.client.post(
            "/api/v1/stores",
            headers=self.headers,
            json={
                "name": "Branch 2",
                "store_type": "retail_pharmacy",
                "address_line1": "123 MG Road",
                "city": "Pune",
                "state": "Maharashtra",
                "pin_code": "411001",
            },
        )
        self.assertEqual(create_res.status_code, 201)

        stores_res = self.client.get("/api/v1/stores", headers=self.headers)
        self.assertEqual(stores_res.status_code, 200)
        store_names = [s["name"] for s in stores_res.get_json()["data"]]
        self.assertIn("Branch 2", store_names)


if __name__ == "__main__":
    unittest.main()
