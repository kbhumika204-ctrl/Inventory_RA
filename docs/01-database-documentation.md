# Database Documentation — LedgerStock ERP

## Migrations (Office PostgreSQL 15+/16+)

| Order | File | Purpose |
|-------|------|---------|
| 1 | `db/migrations/001_phase1_schema.sql` | Auth/RBAC (`users`, `sessions`, `roles`, `permissions`, `role_permissions`, `user_roles`), Configurable SKU Engine (`sku_configs`, `sku_categories`, `sku_subcategories`, `sku_genders`, `sku_colors`, `sku_sizes`, `sku_counters`), Item Master (`items`, `item_photos`, `sku_history`), `vendors`, `customers`, immutable `audit_log`, `import_batches`, `import_row_errors`. |
| 2 | `db/migrations/002_phase2_purchase_inventory.sql` | `document_sequences`, `purchase_orders`/`_lines`/`_charges`, `purchase_invoices`/`_lines`/`_charges`, `stock_adjustments`/`_lines`, append-only `stock_ledger`, derived `stock_balances`, immutability triggers. |
| 3 | `db/migrations/003_phase3_sales_gst.sql` | `sales_orders`/`_lines`, `sales_invoices`/`_lines` (CGST/SGST/IGST breakdown, HSN snapshots), immutability triggers. |
| 4 | `db/migrations/004_phase4_sync_and_reports.sql` | `sync_runs`, `sync_state`, partial reporting indexes on posted invoices. |

## Cloud Reporting Database Schema
- File: `db/cloud/001_cloud_reporting_schema.sql`
- Tables: `sync_receipts` (idempotency), `sync_metadata` (`last_verified_sync`), `rep_items`, `rep_vendors` (**no `bank_details`**), `rep_customers`, `rep_purchase_invoices`, `rep_sales_invoices`.
- Access: Create least-privilege `dashboard_reader` role (`SELECT` only).

## Key Database Guarantees
1. **Unique SKU:** `items.sku UNIQUE` prevents duplicates even under concurrent writes.
2. **Permanent Internal ID:** `items.id UUID` never changes; `sku_history` records SKU renames.
3. **Append-Only Ledger & Audit:** Triggers `trg_stock_ledger_immutable` and `trg_audit_log_immutable` reject all `UPDATE`/`DELETE`.
4. **Immutable Posted Invoices:** Triggers `trg_pi_immutable`, `trg_pi_lines_immutable`, `trg_si_immutable`, and `trg_si_lines_immutable` block modifying financial fields or lines once `POSTED` or `CANCELLED`.
5. **Fast Search at 100k–500k SKUs:** `pg_trgm` GIN indexes on `items(name)` and `items(sku)` + composite filter index + keyset pagination.
6. **Zero Duplicate Vendor Invoices:** Partial unique index `idx_pi_vendor_inv_active` on `(vendor_id, UPPER(vendor_invoice_no)) WHERE status <> 'CANCELLED'`.
