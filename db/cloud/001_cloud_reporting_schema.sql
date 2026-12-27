-- ============================================================================
-- Cloud Reporting Database Schema (Neon PostgreSQL Singapore OR India Server)
-- Strictly READ-ONLY for the Online Manager Dashboard.
-- Sensitive data (vendor bank_details, user password_hash, sessions) is EXCLUDED.
-- ============================================================================

CREATE TABLE IF NOT EXISTS sync_receipts (
    batch_id    UUID PRIMARY KEY,
    entity_type TEXT NOT NULL,
    row_count   INTEGER NOT NULL,
    checksum    TEXT NOT NULL,
    received_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sync_metadata (
    key        TEXT PRIMARY KEY,
    value      JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Sanitized reporting tables (populated ONLY via one-way office sync)
CREATE TABLE IF NOT EXISTS rep_items (
    id              UUID PRIMARY KEY,
    sku             TEXT NOT NULL UNIQUE,
    name            TEXT NOT NULL,
    category_name   TEXT,
    color_name      TEXT,
    size_name       TEXT,
    hsn_code        TEXT,
    gst_rate        NUMERIC(5,2) NOT NULL DEFAULT 0,
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    qty_on_hand     NUMERIC(14,4) NOT NULL DEFAULT 0,
    avg_cost_inr    NUMERIC(14,4) NOT NULL DEFAULT 0,
    stock_value_inr NUMERIC(14,2) NOT NULL DEFAULT 0,
    synced_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rep_vendors (
    id        UUID PRIMARY KEY,
    code      TEXT NOT NULL UNIQUE,
    name      TEXT NOT NULL,
    gstin     TEXT,
    city      TEXT,
    state     TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    -- NO bank_details column by design (stays strictly on office server)
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rep_customers (
    id        UUID PRIMARY KEY,
    code      TEXT NOT NULL UNIQUE,
    name      TEXT NOT NULL,
    gstin     TEXT,
    city      TEXT,
    state     TEXT,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    synced_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rep_purchase_invoices (
    id              UUID PRIMARY KEY,
    invoice_number  TEXT NOT NULL UNIQUE,
    vendor_invoice_no TEXT,
    invoice_date    DATE NOT NULL,
    vendor_id       UUID,
    vendor_name     TEXT,
    currency_code   TEXT,
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0,
    other_charges   NUMERIC(14,2) NOT NULL DEFAULT 0,
    gst_total       NUMERIC(14,2) NOT NULL DEFAULT 0,
    grand_total_inr NUMERIC(14,2) NOT NULL DEFAULT 0,
    status          TEXT NOT NULL,
    synced_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rep_sales_invoices (
    id              UUID PRIMARY KEY,
    invoice_number  TEXT NOT NULL UNIQUE,
    invoice_date    DATE NOT NULL,
    customer_id     UUID,
    customer_name   TEXT,
    is_interstate   BOOLEAN NOT NULL DEFAULT FALSE,
    taxable_total   NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    gst_total       NUMERIC(14,2) NOT NULL DEFAULT 0,
    grand_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
    status          TEXT NOT NULL,
    synced_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rep_pi_date ON rep_purchase_invoices (invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_rep_si_date ON rep_sales_invoices (invoice_date DESC);

-- Optional least-privilege read-only role for Online Dashboard:
-- CREATE ROLE dashboard_reader LOGIN PASSWORD 'strong-secret';
-- GRANT USAGE ON SCHEMA public TO dashboard_reader;
-- GRANT SELECT ON ALL TABLES IN SCHEMA public TO dashboard_reader;
