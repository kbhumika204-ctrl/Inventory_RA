-- ============================================================================
-- Phase 2 Schema: Purchase Orders, Purchase Invoices, Immutable Stock Ledger,
-- Derived Stock Balances, Opening Stock, Returns & Approval-Gated Adjustments
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. DOCUMENT SEQUENCES (Atomic sequential numbering per document type & FY)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS document_sequences (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    doc_type       TEXT NOT NULL,     -- PO, PI, ADJ
    financial_year TEXT NOT NULL,     -- e.g. '2026-27'
    prefix         TEXT NOT NULL,
    last_number    BIGINT NOT NULL DEFAULT 0,
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (doc_type, financial_year)
);

-- ----------------------------------------------------------------------------
-- 2. PURCHASE ORDERS (Never affect stock)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_orders (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    po_number       TEXT NOT NULL UNIQUE,
    po_date         DATE NOT NULL,
    vendor_id       UUID NOT NULL REFERENCES vendors(id),
    currency_code   TEXT NOT NULL DEFAULT 'INR',
    exchange_rate   NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
    subtotal        NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_amount NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    other_charges   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (other_charges >= 0),
    gst_total       NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (gst_total >= 0),
    grand_total     NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
    grand_total_inr NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (grand_total_inr >= 0),
    status          TEXT NOT NULL DEFAULT 'OPEN'
                    CHECK (status IN ('DRAFT', 'OPEN', 'PARTIAL', 'CLOSED', 'CANCELLED')),
    remarks         TEXT,
    version         INTEGER NOT NULL DEFAULT 1,
    created_by      UUID NOT NULL REFERENCES users(id),
    updated_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_po_vendor_date ON purchase_orders (vendor_id, po_date DESC);
CREATE INDEX IF NOT EXISTS idx_po_status_date ON purchase_orders (status, po_date DESC);

CREATE TABLE IF NOT EXISTS purchase_order_lines (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    line_no           INTEGER NOT NULL,
    item_id           UUID NOT NULL REFERENCES items(id),
    sku_snapshot      TEXT NOT NULL,
    name_snapshot     TEXT NOT NULL,
    hsn_snapshot      TEXT,
    gst_rate          NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    qty               NUMERIC(14,4) NOT NULL CHECK (qty > 0),
    received_qty      NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
    unit_rate         NUMERIC(14,4) NOT NULL CHECK (unit_rate >= 0),
    discount_amount   NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_value     NUMERIC(14,2) NOT NULL DEFAULT 0,
    gst_amount        NUMERIC(14,2) NOT NULL DEFAULT 0,
    line_total        NUMERIC(14,2) NOT NULL DEFAULT 0,
    UNIQUE (purchase_order_id, line_no)
);

CREATE INDEX IF NOT EXISTS idx_pol_item ON purchase_order_lines (item_id);
CREATE INDEX IF NOT EXISTS idx_pol_po ON purchase_order_lines (purchase_order_id);

CREATE TABLE IF NOT EXISTS purchase_order_charges (
    id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_order_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
    charge_name       TEXT NOT NULL,
    amount            NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
    gst_rate          NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    gst_amount        NUMERIC(14,2) NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 3. PURCHASE INVOICES (Increase stock ONLY when POSTED; immutable once POSTED)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS purchase_invoices (
    id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    invoice_number       TEXT NOT NULL UNIQUE,
    vendor_invoice_no    TEXT NOT NULL,
    vendor_invoice_date  DATE,
    invoice_date         DATE NOT NULL,
    purchase_order_id    UUID REFERENCES purchase_orders(id),
    vendor_id            UUID NOT NULL REFERENCES vendors(id),
    currency_code        TEXT NOT NULL DEFAULT 'INR',
    exchange_rate        NUMERIC(14,6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
    subtotal             NUMERIC(14,2) NOT NULL DEFAULT 0,
    discount_amount      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    other_charges        NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (other_charges >= 0),
    gst_total            NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (gst_total >= 0),
    grand_total          NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (grand_total >= 0),
    vendor_invoice_total NUMERIC(14,2),
    grand_total_inr      NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (grand_total_inr >= 0),
    status               TEXT NOT NULL DEFAULT 'DRAFT'
                         CHECK (status IN ('DRAFT', 'POSTED', 'CANCELLED')),
    idempotency_key      TEXT UNIQUE,
    remarks              TEXT,
    cancel_reason        TEXT,
    posted_by            UUID REFERENCES users(id),
    posted_at            TIMESTAMPTZ,
    cancelled_by         UUID REFERENCES users(id),
    cancelled_at         TIMESTAMPTZ,
    version              INTEGER NOT NULL DEFAULT 1,
    created_by           UUID NOT NULL REFERENCES users(id),
    created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_pi_vendor_date ON purchase_invoices (vendor_id, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_pi_status_date ON purchase_invoices (status, invoice_date DESC);
CREATE INDEX IF NOT EXISTS idx_pi_po ON purchase_invoices (purchase_order_id) WHERE purchase_order_id IS NOT NULL;
-- Prevent duplicate active vendor invoice numbers for the same vendor
CREATE UNIQUE INDEX IF NOT EXISTS idx_pi_vendor_inv_active
    ON purchase_invoices (vendor_id, UPPER(vendor_invoice_no))
    WHERE status <> 'CANCELLED';

CREATE TABLE IF NOT EXISTS purchase_invoice_lines (
    id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_invoice_id    UUID NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
    purchase_order_line_id UUID REFERENCES purchase_order_lines(id),
    line_no                INTEGER NOT NULL,
    item_id                UUID NOT NULL REFERENCES items(id),
    sku_snapshot           TEXT NOT NULL,
    name_snapshot          TEXT NOT NULL,
    hsn_snapshot           TEXT,
    gst_rate               NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    qty                    NUMERIC(14,4) NOT NULL CHECK (qty > 0),
    unit_rate              NUMERIC(14,4) NOT NULL CHECK (unit_rate >= 0),
    discount_amount        NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (discount_amount >= 0),
    taxable_value          NUMERIC(14,2) NOT NULL DEFAULT 0,
    gst_amount             NUMERIC(14,2) NOT NULL DEFAULT 0,
    line_total             NUMERIC(14,2) NOT NULL DEFAULT 0,
    unit_cost_inr          NUMERIC(14,4) NOT NULL DEFAULT 0 CHECK (unit_cost_inr >= 0),
    UNIQUE (purchase_invoice_id, line_no)
);

CREATE INDEX IF NOT EXISTS idx_pil_item ON purchase_invoice_lines (item_id);
CREATE INDEX IF NOT EXISTS idx_pil_pi ON purchase_invoice_lines (purchase_invoice_id);
CREATE INDEX IF NOT EXISTS idx_pil_po_line ON purchase_invoice_lines (purchase_order_line_id) WHERE purchase_order_line_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS purchase_invoice_charges (
    id                  UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    purchase_invoice_id UUID NOT NULL REFERENCES purchase_invoices(id) ON DELETE CASCADE,
    charge_name         TEXT NOT NULL,
    amount              NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
    gst_rate            NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    gst_amount          NUMERIC(14,2) NOT NULL DEFAULT 0
);

-- ----------------------------------------------------------------------------
-- 4. STOCK ADJUSTMENTS (Opening Stock, Returns, Adjustments w/ Reason & Approval)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_adjustments (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    adj_number       TEXT NOT NULL UNIQUE,
    adj_date         DATE NOT NULL,
    adj_type         TEXT NOT NULL
                     CHECK (adj_type IN ('OPENING', 'ADJUSTMENT', 'RETURN_IN', 'RETURN_OUT')),
    reason           TEXT NOT NULL,
    reference_doc_no TEXT,
    status           TEXT NOT NULL DEFAULT 'PENDING_APPROVAL'
                     CHECK (status IN ('PENDING_APPROVAL', 'POSTED', 'REJECTED', 'CANCELLED')),
    rejection_reason TEXT,
    requested_by     UUID NOT NULL REFERENCES users(id),
    approved_by      UUID REFERENCES users(id),
    posted_at        TIMESTAMPTZ,
    cancelled_by     UUID REFERENCES users(id),
    cancelled_at     TIMESTAMPTZ,
    cancel_reason    TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_adj_status_date ON stock_adjustments (status, adj_date DESC);

CREATE TABLE IF NOT EXISTS stock_adjustment_lines (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    adjustment_id UUID NOT NULL REFERENCES stock_adjustments(id) ON DELETE CASCADE,
    item_id       UUID NOT NULL REFERENCES items(id),
    qty_delta     NUMERIC(14,4) NOT NULL CHECK (qty_delta <> 0),
    unit_cost_inr NUMERIC(14,4) CHECK (unit_cost_inr >= 0),
    remarks       TEXT
);

CREATE INDEX IF NOT EXISTS idx_stock_adj_lines_adj ON stock_adjustment_lines (adjustment_id);
CREATE INDEX IF NOT EXISTS idx_stock_adj_lines_item ON stock_adjustment_lines (item_id);

-- ----------------------------------------------------------------------------
-- 5. IMMUTABLE STOCK LEDGER & DERIVED STOCK BALANCES
--    Formula: Opening + Purchases - Sales + Returns +/- Adjustments
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS stock_ledger (
    id              BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id         UUID NOT NULL REFERENCES items(id),
    movement_type   TEXT NOT NULL CHECK (movement_type IN (
                        'OPENING', 'PURCHASE_IN', 'PURCHASE_CANCEL',
                        'SALE_OUT', 'SALE_CANCEL',
                        'ADJUSTMENT', 'RETURN_IN', 'RETURN_OUT', 'ADJ_CANCEL'
                    )),
    qty_delta       NUMERIC(14,4) NOT NULL CHECK (qty_delta <> 0),
    unit_cost_inr   NUMERIC(14,4),
    source_doc_type TEXT NOT NULL, -- PURCHASE_INVOICE, STOCK_ADJUSTMENT, SALES_INVOICE
    source_doc_id   UUID NOT NULL,
    source_doc_no   TEXT NOT NULL,
    remarks         TEXT,
    movement_date   TIMESTAMPTZ NOT NULL DEFAULT now(),
    created_by      UUID NOT NULL REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_stock_ledger_item_date ON stock_ledger (item_id, movement_date DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_stock_ledger_source ON stock_ledger (source_doc_type, source_doc_id);
CREATE INDEX IF NOT EXISTS idx_stock_ledger_type_date ON stock_ledger (movement_type, movement_date DESC);

-- Read-speed summary strictly derived inside the same TX as stock_ledger
CREATE TABLE IF NOT EXISTS stock_balances (
    item_id          UUID PRIMARY KEY REFERENCES items(id),
    qty_on_hand      NUMERIC(14,4) NOT NULL DEFAULT 0,
    avg_cost_inr     NUMERIC(14,4) NOT NULL DEFAULT 0,
    last_movement_id BIGINT REFERENCES stock_ledger(id),
    updated_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_stock_balances_qty ON stock_balances (qty_on_hand);

-- ----------------------------------------------------------------------------
-- 6. DB-LEVEL IMMUTABILITY TRIGGERS
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION prevent_stock_ledger_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'stock_ledger is append-only; % is not permitted.', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_stock_ledger_immutable ON stock_ledger;
CREATE TRIGGER trg_stock_ledger_immutable
    BEFORE UPDATE OR DELETE ON stock_ledger
    FOR EACH ROW EXECUTE FUNCTION prevent_stock_ledger_mutation();

CREATE OR REPLACE FUNCTION prevent_posted_purchase_invoice_mutation() RETURNS TRIGGER AS $$
BEGIN
    IF OLD.status = 'POSTED' AND TG_OP = 'DELETE' THEN
        RAISE EXCEPTION 'Posted purchase invoice % cannot be deleted.', OLD.invoice_number;
    END IF;
    IF OLD.status = 'POSTED' AND TG_OP = 'UPDATE' THEN
        IF NEW.status NOT IN ('POSTED', 'CANCELLED') THEN
            RAISE EXCEPTION 'Invalid status transition from POSTED for purchase invoice %.', OLD.invoice_number;
        END IF;
        -- Block edits to financial fields on a posted invoice; only cancellation metadata may change
        IF NEW.grand_total <> OLD.grand_total
           OR NEW.subtotal <> OLD.subtotal
           OR NEW.vendor_id <> OLD.vendor_id
           OR NEW.exchange_rate <> OLD.exchange_rate
           OR NEW.invoice_date <> OLD.invoice_date
           OR NEW.vendor_invoice_no <> OLD.vendor_invoice_no THEN
            RAISE EXCEPTION 'Posted purchase invoice % financial fields are immutable.', OLD.invoice_number;
        END IF;
    END IF;
    IF OLD.status = 'CANCELLED' AND TG_OP IN ('UPDATE', 'DELETE') THEN
        RAISE EXCEPTION 'Cancelled purchase invoice % is immutable.', OLD.invoice_number;
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pi_immutable ON purchase_invoices;
CREATE TRIGGER trg_pi_immutable
    BEFORE UPDATE OR DELETE ON purchase_invoices
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_purchase_invoice_mutation();

CREATE OR REPLACE FUNCTION prevent_posted_pi_lines_mutation() RETURNS TRIGGER AS $$
DECLARE
    v_status TEXT;
    v_pi_id UUID;
BEGIN
    v_pi_id := COALESCE(NEW.purchase_invoice_id, OLD.purchase_invoice_id);
    SELECT status INTO v_status FROM purchase_invoices WHERE id = v_pi_id;
    IF v_status IN ('POSTED', 'CANCELLED') THEN
        RAISE EXCEPTION 'Lines of % purchase invoice cannot be modified.', v_status;
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_pi_lines_immutable ON purchase_invoice_lines;
CREATE TRIGGER trg_pi_lines_immutable
    BEFORE INSERT OR UPDATE OR DELETE ON purchase_invoice_lines
    FOR EACH ROW EXECUTE FUNCTION prevent_posted_pi_lines_mutation();
