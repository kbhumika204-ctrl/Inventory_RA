# QA & Testing Report

> **Status:** **Automated build/unit checks PASS. Live PostgreSQL, 100k/500k load tests, restore drill, offline LAN test, and live cloud sync tests are PENDING execution on client/staging infrastructure.**
> **Production-Ready Verdict:** **NOT YET** — do not cut over from Excel until every `PENDING` test below passes and the client + CA sign off.

## 1. Automated Verification Completed Locally
| Suite | Command | Result | Coverage |
|-------|---------|--------|----------|
| SKU Engine unit tests | `npm.cmd run test:unit` | **PASS (3/3)** | `A0001→A9999→B0001`, 259,974 capacity, numeric padding & overflow |
| Purchase & Inventory math | `npm.cmd run test:unit` | **PASS (3/3)** | GST, discounts, charges, FX→INR, weighted average cost, stock formula |
| Sales & GST math | `npm.cmd run test:unit` | **PASS (3/3)** | Mixed GST rates, intra-state CGST/SGST vs IGST, discounts, cancel reversal |
| Sync Security | `npm.cmd run test:unit` | **PASS (3/3)** | HMAC-SHA256 signing, tamper rejection, 5-min replay rejection |
| Security & RBAC | `npm.cmd run test:unit` | **PASS (3/3)** | Unique scrypt salt, SHA-256 hashed session token, unauthorized permission denial |
| TypeScript Strict Check | `npx.cmd tsc --noEmit` | **PASS (0 errors)** | Full codebase across Phases 1–5 |
| Next.js Production Build | `npm.cmd run build` | **PASS (46/46 routes)** | All pages & API routes compiled cleanly |

## 2. Live Infrastructure Tests Required Before Go-Live
| Test Case | PRD Target | Script / Procedure | Status |
|-----------|------------|-------------------|--------|
| Exact SKU lookup @ 100k & 500k | Few ms | `node scripts/benchmark-db.mjs` | PENDING DB |
| Partial name search @ 100k & 500k | `≤ 0.2 s` | `node scripts/benchmark-db.mjs` | PENDING DB |
| Save 50-line invoice | `≤ 2.0 s` | UI / API timing against live DB | PENDING DB |
| Bulk import 100,000 rows | `≤ 15 min` | `generate-test-xlsx.mjs` + `/imports` + `worker:import` | PENDING DB |
| Concurrent SKU & posting test | Zero dupes / drift | Load test + ledger reconciliation SQL | PENDING DB |
| Encrypted backup & restore drill | 100% row match | `backup-encrypted.ps1` + `restore-test.ps1` | PENDING DB |
| Offline office LAN test | Entry continues | Disconnect WAN; verify LAN PO/PI/SI/search | PENDING LAN |
| One-way cloud sync & reconciliation | Office == Cloud | `worker:sync` + cut network mid-run + retry | PENDING CLOUD |
| CA GST Invoice & Summary Review | Written approval | Print PDF + `/gst-summary` reviewed by CA | PENDING CA |
| 2-Week Parallel Run with Excel | Zero variance | Compare stock, purchases, sales daily | PENDING PILOT |
