-- ============================================================================
-- Phase 3 Schema: Sales Orders, Sales Invoices, GST Breakdown (CGST/SGST/IGST)
-- Immutable Posted Invoices & Trigger Protection
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. SALES ORDERS (Never affect stock)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    so_number       TEXT NOT NULL UNIQUE,
    so_date         DATE NOT NULL,
    customer_id     UUID NOT NULL REFERENCES customers(id),
    place_of_supply TEXT,
    is_interstate   BOOLEAN NOT NULL DEFAULT FALSE,
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_total   NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    grand_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'OPEN'
                    CHECK (status IN ('DRAFT', 'OPEN', 'PARTIAL', 'CLOSED', 'CANCELLED')),
    remarks         TEXT,
    version         INTEGER NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL REFERENCES users(id),
    updated_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_so_customer_date ON sales_orders (customer_id, so_date DESC);
CREATE INDEX IF NOT EXISTS idx_so_status_date ON sales_orders (status, so_date DESC);

CREATE TABLE IF NOT EXISTS sales_order_lines (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_order_id  UUID NOT NULL REFERENCES sales_orders(id) ON DELETE CASCADE,
    line_no         INTEGER NOT NULL,
    item_id         UUID NOT NULL REFERENCES items(id),
    sku_snapshot    TEXT NOT NULL,
    name_snapshot   TEXT NOT NULL,
    hsn_snapshot    TEXT,
    gst_rate        NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    qty             NUMERIC(14,4) NOT NULL CHECK (qty > 0),
    invoiced_qty    NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (invoiced_qty >= 0),
    unit_rate       NUMERIC(14,4) NOT NULL CHECK (unit_rate >= 0),
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_value   NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst_amount     NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_amount     NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_amount     NUMERIC(14,2) NOT NULL DEFAULT 0,
    line_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    UNIQUE (sales_order_id, line_no)
);

CREATE INDEX IF NOT EXISTS idx_sol_item ON sales_order_lines (item_id);
CREATE INDEX IF NOT EXISTS idx_sol_so ON sales_order_lines (sales_order_id);

-- ----------------------------------------------------------------------------
-- 2. SALES INVOICES (Decrease stock ONLY when POSTED; immutable once POSTED)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sales_invoices (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number  TEXT NOT NULL UNIQUE,
    invoice_date    DATE NOT NULL,
    sales_order_id  UUID REFERENCES sales_orders(id),
    customer_id     UUID NOT NULL REFERENCES customers(id),
    place_of_supply TEXT,
    is_interstate   BOOLEAN NOT NULL DEFAULT FALSE,
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_total   NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_total      NUMERIC(14,2) NOT NULL DEFAULT 0,
    gst_total       NUMERIC(14,2) NOT NULL DEFAULT 0,
    round_off       NUMERIC(6,2)  NOT NULL DEFAULT 0,
    grand_total     NUMERIC(14,2) NOT NULL DEFAULT 0,
    status          TEXT NOT NULL DEFAULT 'DRAFT'
                    CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
    idempotency_key TEXT UNIQUE,
    remarks         TEXT,
    cancel_reason   TEXT,
    posted_by       UUID REFERENCES users(id),
    posted_at       TIMESTAMPTZ,
    cancelled_by    UUID REFERENCES users(id),
    cancelled_at    TIMESTAMPTZ,
    version         INTEGER NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_si_customer_date ON sales_invoices (customer_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_si_status_date ON sales_invoices (status, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_si_so ON sales_invoices (sales_order_id) WHERE sales_order_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS sales_invoice_lines (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    sales_invoice_id    UUID NOT NULL REFERENCES sales_invoices(id) ON DELETE CASCADE,
    sales_order_line_id UUID REFERENCES sales_order_lines(id),
    line_no             INTEGER NOT NULL,
    item_id             UUID NOT NULL REFERENCES items(id),
    sku_snapshot        TEXT NOT NULL,
    name_snapshot       TEXT NOT NULL,
    hsn_snapshot        TEXT,
    gst_rate            NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    qty                 NUMERIC(14,4) NOT NULL CHECK (qty > 0),
    unit_rate           NUMERIC(14,4) NOT NULL CHECK (unit_rate >= 0),
    discount_amount     NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_value       NUMERIC(14,2) NOT NULL DEFAULT 0,
    cgst_rate           NUMERIC(5,2)  NOT NULL DEFAULT 0,
    sgst_rate           NUMERIC(5,2)  NOT NULL DEFAULT 0,
    igst_rate           NUMERIC(5,2)  NOT NULL DEFAULT 0,
    cgst_amount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    sgst_amount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    igst_amount         NUMERIC(14,2) NOT NULL DEFAULT 0,
    line_total          NUMERIC(14,2) NOT NULL DEFAULT 0,
    UNIQUE (sales_invoice_id, line_no)
);

CREATE INDEX IF NOT EXISTS idx_sil_item ON sales_invoice_lines (item_id);
CREATE INDEX IF NOT EXISTS idx_sil_si ON sales_invoice_lines (sales_invoice_id);
CREATE INDEX IF NOT EXISTS idx_sil_hsn ON sales_invoice_lines (hsn_snapshot) WHERE hsn_snapshot IS NOT NULL;

-- ----------------------------------------------------------------------------
-- 3. DB-LEVEL IMMUTABILITY TRIGGERS FOR SALES INVOICES
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_posted_sales_invoice_mutation() RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'POSTED' AND TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Posted sales invoice % cannot be deleted.', OLD.invoice_number;
    END IF;
    IF OLD.status = 'POSTED' AND TG_OP = 'UPDATE' THEN
        IF NEW.status NOT IN ('POSTED', 'CANCELLED') THEN
            RAISE EXCEPTION 'Invalid status transition from POSTED for sales invoice %.', OLD.invoice_number;
        END IF;
        IF NEW.grand_total <> OLD.grand_total
           OR NEW.taxable_total <> OLD.taxable_total
           OR NEW.customer_id <> OLD.customer_id
           OR NEW.invoice_date <> OLD.invoice_date
           OR NEW.cgst_total <> OLD.cgst_total
           OR NEW.sgst_total <> OLD.sgst_total
           OR NEW.igst_total <> OLD.igst_total THEN
            RAISE EXCEPTION 'Posted sales invoice % financial fields are immutable.', OLD.invoice_number;
        END IF;
    END IF;
    IF OLD.status = 'CANCELLED' AND TG_OP IN ('UPDATE', 'DELETE') THEN
        RAISE EXCEPTION 'Cancelled sales invoice % is immutable.', OLD.invoice_number;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_si_immutable ON sales_invoices;
CREATE TRIGGER trg_si_immutable
    BEFORE UPDATE OR DELETE ON sales_invoices
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_sales_invoice_mutation();

CREATE OR REPLACE FUNCTION prevent_posted_si_lines_mutation() RETURNS TRIGGER AS $$
DECLARE
    v_status TEXT;
    v_si_id UUID;
BEGIN
    v_si_id := COALESCE(NEW.sales_invoice_id, OLD.sales_invoice_id);
    SELECT status INTO v_status FROM sales_invoices WHERE id = v_si_id;
    IF v_status IN ('POSTED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Lines of % sales invoice cannot be modified.', v_status;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_si_lines_immutable ON sales_invoice_lines;
CREATE TRIGGER trg_si_lines_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON sales_invoice_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_si_lines_mutation();
