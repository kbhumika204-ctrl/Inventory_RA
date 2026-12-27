# Known Issues, Open Decisions & Risks

## Pending Client / CA Confirmations
1. **Final SKU Pattern & Attribute Code Lists:** Currently seeded as Draft (`is_confirmed = FALSE`) with zero hardcoded client codes. Client must confirm final lengths, series scope, and code lists before production import.
2. **Stock Trigger Policy:** Implemented as increasing on posted Purchase Invoice and decreasing on posted Sales Invoice (Orders never affect stock). Needs written client sign-off.
3. **Negative Stock Policy:** Defaults to **blocked** (`ALLOW_NEGATIVE_STOCK=false`). Confirm with client.
4. **GST Rules & Invoice Format:** CGST/SGST (50/50) vs IGST logic, HSN summaries, and PDF invoice layout must be reviewed and signed off by the client's Chartered Accountant (CA).
5. **Cloud Hosting Region:** Neon PostgreSQL uses Singapore. Confirm client acceptance or deploy the portable cloud reporting schema to an India-region server.

## Environment & Security Notes
- **Local Dev Machine:** PostgreSQL / Docker / `pg_dump` / `openssl` are not installed on the current workspace machine, so live DB integration tests and 100k/500k benchmarks must be executed on the office/staging server.
- **npm Audit Advisory:** `npm install` reported transitive advisories from `exceljs` sub-dependencies (no direct exposure to unauthenticated public users on the LAN). Keep Excel uploads restricted to authenticated users with `imports.run` permission and monitor upstream updates.
- **LAN TLS:** In production, place Caddy/Nginx with internal HTTPS in front of `localhost:3000` and set `COOKIE_SECURE=true`.
- **MFA for Online Dashboard:** When deploying the separate online read-only dashboard to Vercel/public internet, enable MFA/2FA for all remote manager logins.
