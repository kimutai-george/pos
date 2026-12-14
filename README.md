# Boutique POS — FastAPI + Next.js

A multi-tenant point of sale for small retail. FastAPI + PostgreSQL on the back,
Next.js on the front, and a JSON API designed so a native mobile client can be
added later without touching the backend.

```
pos-fastapi/
├── backend/     FastAPI · SQLAlchemy 2 (async) · PostgreSQL
└── frontend/    Next.js 16 · React 19 · Tailwind 4
```

## Run it

Two terminals. PostgreSQL must be reachable (see `backend/.env`).

**Backend** — http://127.0.0.1:8001

```bash
cd backend
.venv\Scripts\activate          # Windows  (source .venv/bin/activate elsewhere)
python seed.py                  # first run only; --reset to start clean
uvicorn app.main:app --port 8001 --reload
```

**Frontend** — http://localhost:3000

```bash
cd frontend
npm run dev
```

Interactive API docs: http://127.0.0.1:8001/docs

## Sign in

Password for every demo account is `password123`.

| Email | Role | Shop |
|---|---|---|
| `owner@lunaboutique.com` | Owner | Luna Boutique (USD) |
| `manager@lunaboutique.com` | Manager | Luna Boutique (USD) |
| `cashier@lunaboutique.com` | Cashier | Luna Boutique (USD) |
| `owner@nairobithreads.com` | Owner | Nairobi Threads (KES) |
| `cashier@nairobithreads.com` | Cashier | Nairobi Threads (KES) |

Two shops are seeded deliberately — signing into each shows different products,
different sales and a different currency, which is the quickest way to see that
tenant isolation is real.

## Roles

| | Cashier | Manager | Owner |
|---|:--:|:--:|:--:|
| Sell, open/close own shift | ✅ | ✅ | ✅ |
| View sales history | ✅ | ✅ | ✅ |
| Products, stock, categories | — | ✅ | ✅ |
| Refund / void a sale | — | ✅ | ✅ |
| Reports | — | ✅ | ✅ |
| Close a drawer that is badly out | — | ✅ | ✅ |
| Shop settings & staff | — | — | ✅ |

## Multi-tenancy

Every table carries a `tenant_id`, and the tenant is resolved from the
**authenticated user's database record** — never from a token claim — so a
tampered JWT cannot move someone into another shop. Reads are filtered by tenant
in every query; a lookup for another shop's row returns 404, not 403, so the API
never confirms that a record exists elsewhere.

## Money

Amounts are **integer minor units** end to end — no floats anywhere in the money
path. Each shop sets its own:

- `currency_code`, `currency_symbol`, `currency_decimals` (0 for JPY, 2 for most)
- `tax_rate_bp` — tax in basis points (`825` = 8.25%)
- `tax_inclusive` — whether the shelf price already contains tax
- `receipt_prefix`, `receipt_footer`
- `variance_approval_minor` — how far a drawer may be out before a manager must sign off

Calculation order is fixed and lives in exactly one place
(`app/services/sales.py`):

```
line discounts → subtotal → whole-sale discount → tax → total → change
```

`POST /register/quote` prices a cart without saving it, so clients render a live
preview by asking the server rather than reimplementing the rules. The tax rate
is snapshotted onto each sale, so changing the shop's rate never rewrites old
receipts; sale lines snapshot product name/SKU for the same reason.

## Inventory

`inventory_movements` is an append-only ledger (`sale`, `return`, `restock`,
`adjustment`). `product_variants.stock_qty` is a cache of it and only ever moves
inside the same transaction as the movement that justifies it.

Selling below zero is **allowed on purpose** — small shops routinely sell stock
the ledger hasn't caught up with, and blocking checkout is worse than the
inaccuracy. It surfaces on the reports page instead.

## Built for a mobile client

The API is the product; the web app is just its first client.

- **Token auth, no sessions or cookies** — `POST /auth/login` returns an access +
  refresh pair, sent as `Authorization: Bearer`. A native app authenticates
  identically.
- **Versioned** at `/api/v1`, so a shipped mobile build keeps working when the
  web app moves on.
- **Typed OpenAPI schema** at `/openapi.json` — generate a Swift/Kotlin/Dart
  client from it rather than hand-writing models.
- **Server owns the rules.** Totals, tax, rounding, permissions and stock all
  resolve server-side, so a mobile client never has to duplicate them and can't
  drift from the web app.
- **Flat, task-shaped endpoints.** `/catalog` returns exactly what a till screen
  renders; `/register/quote` and `/register/sales` are one call each. No
  chatty joins over a mobile connection.
- **CORS is configurable** via `CORS_ORIGINS` in `backend/.env`.

## Not in this version

Stated plainly so none of it is assumed:

- Partial/line-item refunds — full-sale void or refund only
- Card processing — `card` is recorded as an external terminal, no gateway
- One shop = one location; multiple registers, but not multiple stores
- Barcode hardware, cash-drawer kick, receipt-printer drivers
- Offline mode — the till needs the API reachable
