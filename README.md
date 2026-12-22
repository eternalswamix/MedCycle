<div align="center">

# PillSafe

### *Predict. Prevent. Preserve.*

**Intelligent Pharmaceutical Inventory, FEFO Batch Safety, Expiry Risk Analytics, and Demand Forecasting SaaS**

[![Live App](https://img.shields.io/badge/Live%20Demo-pill--safe--snowy.vercel.app-0d9488?style=for-the-badge&logo=vercel&logoColor=white)](https://pill-safe-snowy.vercel.app)
[![React 19](https://img.shields.io/badge/React-19.3-2563eb?style=for-the-badge&logo=react&logoColor=white)](https://react.dev)
[![Flask 3](https://img.shields.io/badge/Flask-3.1-0b1f3a?style=for-the-badge&logo=flask&logoColor=white)](https://flask.palletsprojects.com)
[![Supabase](https://img.shields.io/badge/Supabase-Postgres%20%2B%20RLS-10b981?style=for-the-badge&logo=supabase&logoColor=white)](https://supabase.com)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache%202.0-f59e0b?style=for-the-badge)](./LICENSE)

[Explore Live Demo](https://pill-safe-snowy.vercel.app) · [Features](#-core-features) · [Architecture](#-architecture) · [Quick Start](#-quick-start) · [API Reference](#-api-reference-apiv1) · [Attribution & License](#-license--mandatory-attribution)

</div>

---

## Why PillSafe?

Pharmacies, clinics, and hospital dispensaries lose significant revenue every year to **silent expiry waste**, fragmented spreadsheets, and manual stock counting — while accidental dispensing of expired or recalled stock puts patient safety at direct risk.

**PillSafe** solves this end-to-end by combining **First-Expired-First-Out (FEFO)** batch governance, **statistical expiry-exposure scoring**, **machine-learning demand forecasting**, and **strict multi-tenant RBAC** into a fast, modern SaaS workspace built for both single-shop pharmacies and multi-branch healthcare networks.

---

## Table of Contents

- [Core Features](#-core-features)
- [Architecture](#-architecture)
- [Role-Based Access Control (RBAC)](#-role-based-access-control-rbac)
- [Tech Stack](#-tech-stack)
- [Quick Start](#-quick-start)
- [Environment Configuration](#-environment-configuration)
- [Database Migrations & Auth Setup](#-database-migrations--supabase-auth-setup)
- [API Reference (`/api/v1`)](#-api-reference-apiv1)
- [Testing & Verification](#-testing--verification)
- [Security Controls & Honest Limitations](#-security-controls--honest-limitations)
- [License & Mandatory Attribution](#-license--mandatory-attribution)

---

## Core Features

### 1. Executive Intelligence Dashboard
- **Real-Time KPI Cards:** Total Stock Value (`INR`), Expiring Soon (`≤ 30d` & `≤ 7d`), At-Risk Batches, and Stock Health score backed by live sparklines and radial rings.
- **Expiry Risk Distribution & Movement Curves:** Interactive Recharts donut breakdown (`LOW`, `MEDIUM`, `HIGH`, `QUARANTINE`, `EXPIRED`) paired with `7D` / `14D` / `30D` reconstructed stock movement curves.
- **Urgent Alerts Feed & Bottom Insights:** Clickable high-severity alert queue, Top Medicines by Demand bars, `7D` / `30D` / `90D` dispensing trend chart, and Risk Reduction optimization meter.

### 2. Smart Inventory, FEFO Batch Ledger & Multi-Batch Deduction
- **Intelligent Medicine Catalog:** Store-scoped SKU directory with smart formulation presets, auto-inferred dosage form / unit / storage condition, and duplicate variant prevention.
- **FEFO Batch Tracking:** Sorted automatically by earliest expiry date with unique organization-wide batch number enforcement, manufacture/expiry date guards, and quarantine isolation warnings.
- **Dispensing, Ward Usage & Write-Offs:** Integrated stock movement workflow supporting **automatic FEFO multi-batch deduction** or single-batch deduction, previewing batch deductions before saving while strictly blocking `EXPIRED` and quarantined batches from dispensing.

### 3. Expiry Risk Engine & Reports
- **Automated Risk Scoring:** Evaluates days-to-expiry, active velocity, and projected unused stock value (`INR`) across batches.
- **Actionable Alert Queue:** Filter by severity (`EXPIRED`, `QUARANTINE`, `HIGH`, `MEDIUM`, `LOW`), toggle resolved history, and run manual risk re-analysis.
- **Reports & CSV Exports:** Category valuation summary, Highest Exposure Batches ranking, and 1-click CSV exports for Batches and Dispensing history.

### 4. Demand Forecasting & Holdout Evaluation
- **Horizon Planning (`7`–`90` Days):** Moving-average (`7`, `14`, `30`-day MA) consumption forecasts computing **Safety Stock**, **Reorder Point**, **Target Stock**, **Suggested Order Quantity**, and **Overstock Threshold**.
- **Transparent Model Evaluation:** Historical vs. predicted Recharts curve paired with holdout **MAE / RMSE** error benchmarks and clinical planning disclaimers.

### 5. Single-Pharmacy & Multi-Store SaaS Workspaces
- **Dual Workspace Modes:** Seamless onboarding for either **Single Pharmacy** (focused 1-shop experience) or **Multi-Store Organization** (multiple branches, central warehouses, org/store switcher).
- **1-Click Upgrade:** Single-shop workspaces can upgrade directly to Multi-Store inside **Settings** without losing data.
- **Unified Settings & Team Invitations:** Manage general preferences, store details, role assignments, shareable team invite links, and organization profiles in one tabbed `/settings` workspace.

### 6. Polished SaaS UX & Strict Input Hardening
- **Light & Obsidian-Navy Dark Theme:** Refined dual-theme experience with `color-scheme` support, tone-matched dark cards, and accessible contrast.
- **Smart Productivity Controls:** `Ctrl + K` Command Palette (instant search across pages, medicines, batches, and layout actions), dockable Left/Right sidebar, DiceBear unique user avatars, and **`10 / 20 / 50` smart pagination** on long catalogs and queues.
- **End-to-End Validation:** Country-code selector + exact **10-digit** phone validation, special-character guards across names/codes/licenses/addresses/notes, Indian city-state-PIN cross-validation, and immutable emails after workspace/store creation.

---

## Architecture

```mermaid
flowchart LR
    U["Browser Client<br/>React 19 + Vite + Tailwind v4<br/>Recharts + Supabase Auth"] -->|HTTPS + Bearer JWT<br/>X-Organization-Id / X-Store-Id| A["Flask 3 REST API (/api/v1)<br/>JWKS Auth + RBAC + SWR Cache"]
    A -->|SQLAlchemy + Connection Pool| D[("Supabase PostgreSQL<br/>RLS + Constraints + Triggers")]
    U <-->|Session / PKCE / Reset| S["Supabase Auth"]
    A -->|JWKS Public Key Verification| S
```

### Multi-Tenant Hierarchy

`Organization` → `Stores / Branches` → `Users (Profiles)` → `Roles & Permissions`

Every protected API request validates the caller's Supabase JWT, checks active membership and role permissions in both the selected `Organization` (`X-Organization-Id`) and `Store` (`X-Store-Id`), and backs up application checks with database-level Supabase **Row Level Security (RLS)**.

---

## Role-Based Access Control (RBAC)

| Role | Scope & Responsibilities |
| :--- | :--- |
| **`owner`** | Full organization governance, multi-store upgrade, stores, team/roles, audit logs, and all operations |
| **`admin`** | Store & team management (excluding owner modification) and full inventory/risk/forecast access |
| **`pharmacist`** | Medicines, batches, quarantine/recall safety actions, risk analysis, dispensing, and forecasts |
| **`inventory_manager`** | Catalog management, batch receiving/updates, stock adjustments, risk analysis, and forecasts |
| **`staff`** | View inventory/risk/forecasts, receive batches, update quantities, and record sales/ward dispensing |
| **`viewer`** | Read-only visibility across authorized organization and branch records |

---

## Tech Stack

| Layer | Technologies |
| :--- | :--- |
| **Frontend** | React `19.3`, Vite `8.4`, Tailwind CSS `v4`, React Router `v7`, Recharts `3.11`, `@supabase/supabase-js` |
| **Backend** | Python `3`, Flask `3.1`, Flask-SQLAlchemy `3.1`, Gunicorn, PyJWT (`RS256`/`ES256` JWKS & `HS256`), `cryptography` |
| **Analytics** | `numpy`, `pandas`, `scikit-learn` |
| **Database & Auth** | Supabase PostgreSQL with Row Level Security (RLS) + Supabase Auth |
| **Hosting** | Vercel (Frontend) · Render (Backend API) · Supabase (DB & Auth) |

---

## Quick Start

### Prerequisites
- **Node.js** `>= 20` & **npm**
- **Python** `>= 3.11`
- A **Supabase** project (PostgreSQL + Auth)

### 1. Clone the Repository

```bash
git clone https://github.com/eternalswamix/PillSafe.git
cd PillSafe
```

### 2. Configure & Run the Backend

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
# Edit backend/.env with your DATABASE_URL, SUPABASE_URL, and SECRET_KEY
python run.py
```

Backend runs by default on `http://127.0.0.1:5000`.

### 3. Configure & Run the Frontend

```bash
cd frontend
npm install
cp .env.example .env
# Edit frontend/.env with API_BASE_URL, SUPABASE_URL, and SUPABASE_ANON_KEY
npm run dev
```

Frontend runs on `http://localhost:5173`.

> **API Testing:** Import [`docs/postman/MediCycle_AI.postman_collection.json`](docs/postman/MediCycle_AI.postman_collection.json) and [`docs/postman/MediCycle_AI.local.postman_environment.json`](docs/postman/MediCycle_AI.local.postman_environment.json) into Postman to test endpoints directly.

---

## Environment Configuration

### Backend (`backend/.env`)

| Variable | Description |
| :--- | :--- |
| `DATABASE_URL` | Supabase PostgreSQL connection string (`postgresql://...`) |
| `SUPABASE_URL` | Supabase project URL (`https://<project-ref>.supabase.co`) for JWKS JWT verification |
| `SUPABASE_JWT_SECRET` | Optional legacy `HS256` JWT secret (only needed if using `HS256` tokens) |
| `SUPABASE_JWT_AUDIENCE` | Expected JWT audience (`authenticated` by default) |
| `CORS_ORIGINS` | Comma-separated allowed frontend origins (e.g. `http://localhost:5173,https://pill-safe-snowy.vercel.app`) |
| `SECRET_KEY` | Strong random cryptographic secret for Flask |

### Frontend (`frontend/.env`)

| Variable | Description |
| :--- | :--- |
| `API_BASE_URL` | Flask API base URL (`http://127.0.0.1:5000/api/v1`) |
| `SUPABASE_URL` | Supabase project URL |
| `SUPABASE_ANON_KEY` | Supabase public anon key |

> **Security Note:** Never expose `SUPABASE_SERVICE_ROLE_KEY`, `DATABASE_URL`, or `SUPABASE_JWT_SECRET` in `frontend/.env` or client bundles.

---

## Database Migrations & Supabase Auth Setup

1. Open the **Supabase SQL Editor** for your project and execute migrations in order:
   - [`docs/migrations/001_multi_tenant_auth_rls.sql`](docs/migrations/001_multi_tenant_auth_rls.sql) — Idempotent multi-tenant schema, RBAC tables, `store_id` backfill, and RLS policies.
   - [`docs/migrations/003_unique_emails_and_store_mode_rules.sql`](docs/migrations/003_unique_emails_and_store_mode_rules.sql) — Unique store/org email indexes and single-pharmacy vs. multi-store database rules.
   - Optional demo binding template: [`docs/migrations/002_claim_existing_demo_org_example.sql`](docs/migrations/002_claim_existing_demo_org_example.sql)
   - Rollback scripts are available in `docs/migrations/*_rollback.sql`.
2. In **Supabase Dashboard → Authentication → URL Configuration**:
   - **Site URL:** `http://localhost:5173` (or `https://pill-safe-snowy.vercel.app` in production)
   - **Redirect URLs:** Add `http://localhost:5173/**` (and `https://pill-safe-snowy.vercel.app/**`)

---

## API Reference (`/api/v1`)

| Domain | Endpoints |
| :--- | :--- |
| **Health** | `GET /health` |
| **Auth & Onboarding** | `GET /auth/me`, `PUT /auth/profile`, `POST /onboarding/register` |
| **Organizations & Stores** | `GET/POST /organizations`, `PUT /organizations/<org_id>`, `GET/POST /stores`, `PUT /stores/<store_id>` |
| **RBAC & Audit** | `GET /roles`, `GET /audit-logs` |
| **Team & Invitations** | `GET/PUT/DELETE /team/members`, `GET/POST/DELETE /team/invitations`, `POST /team/invitations/accept` |
| **Catalog & Batches** | `GET/POST /medicines`, `PUT /medicines/<medicine_id>`, `GET/POST /batches`, `PUT /batches/<batch_id>` |
| **Dispensing & Adjustments** | `GET/POST /sales` |
| **Risk Intelligence** | `GET /risk/summary`, `GET /risk/alerts`, `POST /risk/analyze`, `PATCH /risk/alerts/<alert_id>/resolve` |
| **Dashboard & Forecasts** | `GET /dashboard/summary`, `POST /forecast/generate`, `GET /forecast/<medicine_id>` |

---

## Testing & Verification

### Backend Multi-Tenant, Security, Risk & Forecast Suites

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

---

## Security Controls & Honest Limitations

**Implemented Controls:**
- Server-side Supabase JWT verification (`exp`, `aud`, `iss`, `sub`, cryptographic signature via JWKS / `HS256`) on all protected routes.
- Server-side organization and store context validation (`X-Organization-Id`, `X-Store-Id`) paired with Supabase PostgreSQL RLS policies.
- Strict server-side & client-side input sanitization (special-character guards, exact 10-digit + country code phone normalization, Indian city/state/PIN checks, unique batch/medicine rules, and immutable emails on edit).
- Parameterized SQLAlchemy queries, security HTTP headers (`X-Frame-Options`, `X-Content-Type-Options`, HSTS), sliding-window rate limiting, and secret-redacted structured JSON request logging.

**Honest Operational Notes:**
- Sliding-window rate limiting and SWR response caches are in-memory per Gunicorn worker (pair with Redis when scaling across multiple workers).
- Team invitations return a one-time shareable invite link when no external SMTP/transactional email provider is configured.

---

## License & Mandatory Attribution

This repository is licensed under the **Apache License, Version 2.0** — see [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE) for full legal terms.

**Attribution Requirement:** Anyone using, deploying, forking, showcasing, or building derivative works from **PillSafe** **must retain copyright/NOTICE attributions and give visible credit** to the original project and author:

```markdown
Powered by PillSafe — Created by Madhav Swami (@eternalswamix)
https://github.com/eternalswamix/PillSafe
```

---

<div align="center">

If **PillSafe** helped you or inspired your work, please consider giving this repository a **Star**!

</div>
