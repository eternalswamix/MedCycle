# MediCycle AI

Multi-tenant pharmacy inventory, FEFO batch tracking, expiry risk intelligence, and demand forecasting platform.

## Architecture Overview

- **Frontend:** React 19, Vite, Tailwind CSS v4, React Router, Recharts, `@supabase/supabase-js`
- **Backend:** Python 3, Flask, SQLAlchemy, PyJWT (`RS256`/`ES256` JWKS & `HS256`), scikit-learn / pandas
- **Database & Identity:** Supabase PostgreSQL with Row Level Security (RLS) + Supabase Auth

### Multi-Tenant Hierarchy

`Organization` → `Stores / Branches` → `Users (Profiles)` → `Roles & Permissions`

Supported roles:
- `owner` — Full organization, store, team, audit, and operational governance
- `admin` — Store & team management (excluding owner modification) and all operational workflows
- `pharmacist` — Medicines, batches, quarantine/recall safety actions, risk analysis, dispensing, forecasts
- `inventory_manager` — Catalog, batches, stock adjustments, risk analysis, forecasts
- `staff` — View inventory/risk/forecasts, receive batches, update quantities, record sales
- `viewer` — Read-only access to authorized organization/store data

## Environment Configuration

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and configure:
- `DATABASE_URL` — Supabase PostgreSQL connection string (`postgresql://...`)
- `SUPABASE_URL` — Your Supabase project URL (e.g. `https://<project-ref>.supabase.co`) used for JWKS JWT verification and issuer validation
- `SUPABASE_JWT_SECRET` — Optional legacy HS256 JWT secret (only needed if your Supabase project uses HS256 tokens)
- `SUPABASE_JWT_AUDIENCE` — `authenticated` (default)
- `CORS_ORIGINS` — Comma-separated allowed frontend origins (e.g. `http://localhost:5173`)
- `SECRET_KEY` — Strong random secret for Flask

### Frontend (`frontend/.env`)

Copy `frontend/.env.example` to `frontend/.env` and configure:
- `VITE_API_BASE_URL` — Flask API base URL (`http://127.0.0.1:5000/api/v1`)
- `VITE_SUPABASE_URL` — Supabase project URL
- `VITE_SUPABASE_ANON_KEY` — Supabase public anon key

> **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, or `SUPABASE_JWT_SECRET` in `frontend/.env` or client code.

## Database Migrations & Supabase Setup

1. Open the **Supabase SQL Editor** for your project.
2. Run [`docs/migrations/001_multi_tenant_auth_rls.sql`](docs/migrations/001_multi_tenant_auth_rls.sql).
   - Non-destructive & idempotent: preserves all existing organizations and domain records.
   - Creates `stores`, `profiles`, `roles`, `permissions`, `role_permissions`, `organization_members`, `store_memberships`, `invitations`, and `audit_logs`.
   - Adds `store_id` to `medicines`, `inventory_batches`, `sales_records`, `risk_alerts`, and `forecasts`, creates a primary store for any existing organization, and backfills `store_id` safely.
   - Enables membership-based RLS policies on all public tables.
3. Optional: To bind a Supabase Auth user to a pre-existing organization (such as preserved demo data), adapt [`docs/migrations/002_claim_existing_demo_org_example.sql`](docs/migrations/002_claim_existing_demo_org_example.sql).
4. Rollback script: [`docs/migrations/001_multi_tenant_auth_rls_rollback.sql`](docs/migrations/001_multi_tenant_auth_rls_rollback.sql).

### Supabase Auth Dashboard Configuration

1. **Authentication → Providers → Email:** Enable Email/Password authentication.
2. **Authentication → URL Configuration:**
   - Set **Site URL** to your frontend origin (e.g. `http://localhost:5173`).
   - Add **Redirect URLs**: `http://localhost:5173/login` and `http://localhost:5173/reset-password` (plus production equivalents).

## Local Development

### Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
python run.py
```

### Frontend

```bash
cd frontend
npm install
npm run dev
```

## Testing

### Backend Unit, Multi-Tenant & Security Tests

```bash
cd backend
.venv/bin/python -m unittest discover -s tests -v
```

### Frontend Lint & Production Build

```bash
cd frontend
npm run lint
npm run build
```

## Key API Endpoints (`/api/v1`)

- `GET /health` — Service & database connectivity status
- `GET /auth/me`, `PUT /auth/profile` — Current user workspace, memberships, and profile updates
- `POST /onboarding/register` — Single-pharmacy or multi-store workspace provisioning
- `GET /organizations`, `POST /organizations`, `PUT /organizations/<id>` — Organization management
- `GET /stores`, `POST /stores`, `PUT /stores/<id>` — Store/branch management
- `GET /roles`, `GET /audit-logs` — RBAC role definitions and organization audit trail
- `GET /team/members`, `PUT /team/members/<id>`, `DELETE /team/members/<id>` — Team & role administration
- `GET /team/invitations`, `POST /team/invitations`, `DELETE /team/invitations/<id>`, `POST /team/invitations/accept` — Invitations
- `GET /medicines`, `POST /medicines`, `PUT /medicines/<id>` — Store-scoped medicine catalog
- `GET /batches`, `POST /batches`, `PUT /batches/<id>` — FEFO batches & automatic risk evaluation
- `GET /sales`, `POST /sales` — Pharmacy sales, ward usage, and adjustment write-offs
- `GET /risk/summary`, `GET /risk/alerts`, `POST /risk/analyze`, `PATCH /risk/alerts/<id>/resolve` — Expiry risk intelligence
- `POST /forecast/generate`, `GET /forecast/<medicine_id>` — Demand forecasting

## Security Controls & Honest Limitations

Implemented controls:
- Server-side Supabase JWT verification (`exp`, `aud`, `iss`, `sub`, signature via JWKS or `HS256`) on all protected endpoints
- Server-side membership and RBAC authorization for both organization and store scoping (`X-Organization-Id`, `X-Store-Id`)
- Supabase RLS policies enforcing active org/store membership via `auth.uid()`
- Strict input validation, SQLAlchemy parameterized queries, CORS allowlist, security HTTP headers, request size limits, sliding-window rate limiting, and structured JSON audit/request logging with secret redaction

Known limitations:
- In-memory rate limiting resets per process and is not shared across multiple horizontal workers (use Redis-backed rate limiting when scaling out).
- Invitation delivery returns a one-time shareable invite link when an outbound transactional email service is not configured.
- Client-side Supabase Auth requires `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`, and the backend requires `SUPABASE_URL` (and/or `SUPABASE_JWT_SECRET`) configured in `.env`.
