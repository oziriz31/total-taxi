# TotalTaxi — Taxi Management Module

Digital replacement for the paper "Taxi Booking Form" (TotalEnergies Marketing Mauritius policy
CR-PROC-MU-RH-12 v3). Standalone now, pluggable later into a modular HR platform.

See [`specs/001-taxi-management/`](specs/001-taxi-management/) for the spec, plan, data model,
API contracts, and the [quickstart / validation guide](specs/001-taxi-management/quickstart.md).

## Stack

- **client/** — React 19 + TypeScript + Vite + MUI 9 SPA
- **server/** — Node + Express + Prisma + Zod REST API
- **PostgreSQL 16** in every environment (local via `docker-compose`, plus CI and production)

## Local setup

```bash
docker compose up -d db                       # PostgreSQL on :5432
cp server/.env.example server/.env            # then edit if needed
npm install && npm --prefix server install && npm --prefix client install
npm --prefix server run prisma:migrate        # apply schema
npm --prefix server run seed                  # demo employees + logins
npm run dev                                   # server :4000, client :5173
```

Open http://localhost:5173 → sign in. Seed accounts all use password **`password123`**:
`carine.miremont@…` (ManCom), `kammal.baboo@…` (HR + ManCom), `priya.ramsamy@…` (manager),
`jean.marie@…` (employee), `ashwina.gopal@…` (employee).

## Authentication

Email + password with argon2id hashing and opaque server-side sessions (httpOnly `ttx_session`
cookie). Built behind the `AuthProvider` seam in `server/src/auth/` so the platform's shared
identity/SSO module can replace it later without touching routes. The old "log in as" picker and
`X-Employee-Id` header are gone.

## Tests

```bash
npm run lint          # oxlint (both packages)
npm run typecheck     # tsc (both packages)
npm --prefix server run test:unit          # pure logic, no DB
npm --prefix server run test:integration   # Supertest + Postgres (needs .env.test DB)
npm --prefix client test                   # React Testing Library smoke tests
```

Coverage mapping: [`specs/001-taxi-management/coverage-checklist.md`](specs/001-taxi-management/coverage-checklist.md).
CI runs everything against a `postgres:16` service container — see `.github/workflows/ci.yml`.
