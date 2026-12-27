# Final Launch Checklist & Sign-Off Gate

**Do NOT switch off the Excel workflow until every critical box below is checked and signed.**

## 1. Infrastructure & Security
- [ ] Office server installed with **RAID-1 mirrored disks**, **UPS**, and static LAN IP.
- [ ] Office port `5432` and app port `3000` blocked from public internet.
- [ ] Internal HTTPS reverse proxy configured (`COOKIE_SECURE=true`).
- [ ] Individual named accounts created via `/api/v1/users`; default seeded admin password changed.
- [ ] Cloud reporting DB deployed (`db/cloud/001_cloud_reporting_schema.sql`) with read-only `dashboard_reader` role and MFA enabled for remote managers.

## 2. Database, Backups & Sync
- [ ] Migrations `001`–`004` applied and `seed.mjs` executed.
- [ ] Client-confirmed SKU pattern & code lists entered; `is_confirmed = TRUE`.
- [ ] Nightly encrypted backup (`backup-encrypted.ps1`) scheduled with off-site copy verified.
- [ ] Full restore test (`restore-test.ps1`) passed on a separate test database.
- [ ] Daily outbound sync (`worker:sync`) scheduled and reconciliation verified (`Office == Cloud`).

## 3. Performance & QA Verification
- [ ] 100,000-row Excel import completes in `≤ 15 minutes` with zero duplicate SKUs.
- [ ] Partial name search verified at `≤ 0.2 s` on 100k items and benchmarked at 500k items.
- [ ] 50-line invoice posting completes in `≤ 2 s`.
- [ ] Ledger vs balance reconciliation reports `drift_items = 0`.
- [ ] Offline office LAN test passed (no internet required for daily office entry).
- [ ] Audit log records logins, creates, edits, SKU changes, posts, cancellations, and approvals.

## 4. Pilot, Training & Approvals
- [ ] Office staff trained on all 5 modules.
- [ ] **Two-week parallel run** completed alongside Excel with all stock/purchase/sales discrepancies resolved.
- [ ] Chartered Accountant (CA) approved PDF invoice format & GST summary output.
- [ ] **Client Final Acceptance Sign-Off:** Name: ____________________  Date: __________
