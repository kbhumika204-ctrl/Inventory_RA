# User Guide — LedgerStock ERP

## Navigation & Roles
Every user receives an **individual account** (shared logins are prohibited). Permissions are enforced server-side:
- **Admin:** Full access including SKU Engine, user management, audit logs, sync monitor.
- **Manager:** Master management, posting/cancelling invoices, approving stock adjustments, GST & reports.
- **Purchase Staff:** View items/vendors; create POs and draft Purchase Invoices.
- **Sales Staff:** View items/customers/stock; create SOs and draft Sales Invoices.
- **Store Staff:** View stock & ledger; request Opening Stock / Returns / Adjustments for manager approval.

## Daily Workflows
1. **Item Master (`/items`):** Search by SKU, name, legacy code, or HSN. Click **New Product** to auto-generate a unique SKU (system warns if similar products exist). To rename a SKU later, open the item and click **Change SKU (Tracked)** — history is preserved automatically.
2. **SKU Engine (`/sku-engine`):** Admin configures pattern segments, series style/scope, and client-approved attribute code lists before marking the pattern **Client Confirmed**.
3. **Bulk Excel Import (`/imports`):** Upload `.xlsx` → map columns → queue job. Monitor live progress and download the **Errors CSV** for any duplicates or invalid rows.
4. **Purchase Inward (`/purchase-orders` → `/purchase-invoices`):**
   - Creating a **PO** does **not** change stock.
   - Click **Create Invoice →** from an Open/Partial PO to record actual received quantities, currency/FX rate, discounts, and charges.
   - Click **Post** to lock the invoice and increase stock atomically.
   - Mistakes on posted invoices are corrected by **Cancel** (requires reason; reverses stock).
5. **Sales (`/sales-orders` → `/sales-invoices`):**
   - Creating an **SO** shows live available stock and does **not** deduct stock.
   - Click **Convert to Invoice →** to create a draft Sales Invoice, then **Post** to deduct stock.
   - Click **PDF** to download the A4 Tax Invoice.
6. **Inventory & Stock (`/inventory`):** View derived balance (`Opening + Purchases − Sales + Returns ± Adjustments`), inspect traceable movements, and submit/approve Opening Stock, Return, or Adjustment requests.
7. **Reports (`/reports`, `/gst-summary`, `/dashboard`):** Filter by date/SKU/party and export to **Excel (.xlsx)**, **PDF (.pdf)**, or **Print**.
8. **Cloud Sync (`/sync`):** Monitor daily outbound sync status, reconciliation totals, and any failed runs.
