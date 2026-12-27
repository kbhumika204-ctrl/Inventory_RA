-- ============================================================================
-- Phase 1 Schema: Master Management, Configurable SKU Engine, Auth/RBAC,
-- Immutable Audit Log, and Staged Bulk Excel Import (100k - 500k+ products)
-- Target: PostgreSQL 15+ / 16+
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ----------------------------------------------------------------------------
-- 0. SCHEMA MIGRATIONS TRACKER
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS schema_migrations (
    version    TEXT PRIMARY KEY,
    applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 1. AUTHENTICATION & ROLE-BASED ACCESS CONTROL (RBAC)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    email         TEXT NOT NULL UNIQUE,
    full_name     TEXT NOT NULL,
    password_hash TEXT NOT NULL, -- Node crypto.scrypt: salt:derivedHex
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    last_login_at TIMESTAMPTZ,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    user_id    UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    token_hash TEXT NOT NULL UNIQUE, -- SHA-256 of cookie token
    ip_address INET,
    user_agent TEXT,
    expires_at TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions (user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires_at ON sessions (expires_at);

CREATE TABLE IF NOT EXISTS roles (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL,
    description TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS permissions (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code        TEXT NOT NULL UNIQUE,
    module      TEXT NOT NULL,
    description TEXT
);

CREATE TABLE IF NOT EXISTS role_permissions (
    role_id       UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    permission_id UUID NOT NULL REFERENCES permissions(id) ON DELETE CASCADE,
    PRIMARY KEY (role_id, permission_id)
);

CREATE TABLE IF NOT EXISTS user_roles (
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role_id UUID NOT NULL REFERENCES roles(id) ON DELETE CASCADE,
    PRIMARY KEY (user_id, role_id)
);

-- ----------------------------------------------------------------------------
-- 2. CONFIGURABLE SKU ENGINE & ATTRIBUTE MASTERS
--    (NO unconfirmed client codes are hardcoded; admin configures them)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS sku_configs (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name          TEXT NOT NULL,
    description   TEXT,
    -- Ordered JSON array of segments:
    -- [{ "key": "year"|"category"|"gender"|"color"|"size"|"series",
    --    "label": "Year", "length": 4, "padChar": "0", "required": true }]
    segments      JSONB NOT NULL,
    separator     TEXT NOT NULL DEFAULT '',
    series_style  TEXT NOT NULL DEFAULT 'ALPHANUMERIC'
                  CHECK (series_style IN ('NUMERIC', 'ALPHANUMERIC')),
    series_scope  TEXT NOT NULL DEFAULT 'GLOBAL'
                  CHECK (series_scope IN ('GLOBAL', 'BY_COMBINATION', 'BY_YEAR')),
    series_length INTEGER NOT NULL DEFAULT 5 CHECK (series_length BETWEEN 3 AND 10),
    is_confirmed  BOOLEAN NOT NULL DEFAULT FALSE, -- TRUE only after client sign-off
    is_active     BOOLEAN NOT NULL DEFAULT TRUE,
    version       INTEGER NOT NULL DEFAULT 1,
    updated_by    UUID REFERENCES users(id),
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Ensure at most one active SKU configuration at a time
CREATE UNIQUE INDEX IF NOT EXISTS idx_sku_configs_single_active
    ON sku_configs (is_active)
    WHERE is_active = TRUE;

CREATE TABLE IF NOT EXISTS sku_categories (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL UNIQUE,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sku_subcategories (
    id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    category_id UUID NOT NULL REFERENCES sku_categories(id),
    code        TEXT NOT NULL,
    name        TEXT NOT NULL,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (category_id, code),
    UNIQUE (category_id, name)
);

CREATE INDEX IF NOT EXISTS idx_sku_subcategories_category ON sku_subcategories (category_id);

CREATE TABLE IF NOT EXISTS sku_genders (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL UNIQUE,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sku_colors (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL UNIQUE,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sku_sizes (
    id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code       TEXT NOT NULL UNIQUE,
    name       TEXT NOT NULL UNIQUE,
    is_active  BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Race-free atomic counter for SKU series generation
CREATE TABLE IF NOT EXISTS sku_counters (
    scope_key  TEXT PRIMARY KEY,
    last_value BIGINT NOT NULL DEFAULT 0,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 3. ITEM MASTER (Permanent UUID id + DB-enforced unique SKU)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS items (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(), -- Never changes
    sku             TEXT NOT NULL UNIQUE,
    legacy_code     TEXT,
    name            TEXT NOT NULL,
    description     TEXT,
    sku_year        TEXT NOT NULL,
    category_id     UUID NOT NULL REFERENCES sku_categories(id),
    subcategory_id  UUID REFERENCES sku_subcategories(id),
    gender_id       UUID REFERENCES sku_genders(id),
    color_id        UUID REFERENCES sku_colors(id),
    size_id         UUID REFERENCES sku_sizes(id),
    hsn_code        TEXT,
    gst_rate        NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
    unit_of_measure TEXT NOT NULL DEFAULT 'PCS',
    approval_status TEXT NOT NULL DEFAULT 'APPROVED'
                    CHECK (approval_status IN ('PENDING', 'APPROVED', 'REJECTED')),
    is_active       BOOLEAN NOT NULL DEFAULT TRUE,
    version         INTEGER NOT NULL DEFAULT 1, -- Optimistic concurrency lock
    created_by      UUID REFERENCES users(id),
    updated_by      UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Fast exact + fuzzy/partial search for 100k - 500k products
CREATE INDEX IF NOT EXISTS idx_items_name_trgm ON items USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_items_sku_trgm  ON items USING gin (sku gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_items_legacy_code ON items (legacy_code) WHERE legacy_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_filter
    ON items (is_active, category_id, gender_id, color_id, size_id, sku);
CREATE INDEX IF NOT EXISTS idx_items_subcategory ON items (subcategory_id) WHERE subcategory_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_hsn ON items (hsn_code) WHERE hsn_code IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_items_created_id ON items (created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS idx_items_sku_id ON items (sku ASC, id ASC);

CREATE TABLE IF NOT EXISTS item_photos (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    item_id         UUID NOT NULL REFERENCES items(id) ON DELETE CASCADE,
    file_path       TEXT NOT NULL, -- Stored relative to PHOTO_STORAGE_DIR
    original_name   TEXT NOT NULL,
    mime_type       TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL CHECK (file_size_bytes > 0),
    is_primary      BOOLEAN NOT NULL DEFAULT TRUE,
    uploaded_by     UUID REFERENCES users(id),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_item_photos_item ON item_photos (item_id);

-- Preserves full history when a SKU is changed without breaking historical refs
CREATE TABLE IF NOT EXISTS sku_history (
    id         BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    item_id    UUID NOT NULL REFERENCES items(id),
    old_sku    TEXT NOT NULL,
    new_sku    TEXT NOT NULL,
    reason     TEXT NOT NULL,
    changed_by UUID REFERENCES users(id),
    changed_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_sku_history_item ON sku_history (item_id, changed_at DESC);
CREATE INDEX IF NOT EXISTS idx_sku_history_old_sku ON sku_history (old_sku);

-- ----------------------------------------------------------------------------
-- 4. VENDOR MASTER & CUSTOMER MASTER
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS vendors (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    contact_person TEXT,
    phone          TEXT,
    email          TEXT,
    gstin          TEXT,
    pan            TEXT,
    address_line1  TEXT,
    address_line2  TEXT,
    city           TEXT,
    state          TEXT,
    pincode        TEXT,
    country        TEXT NOT NULL DEFAULT 'India',
    bank_details   TEXT, -- Kept strictly local; excluded from future cloud sync
    notes          TEXT,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    version        INTEGER NOT NULL DEFAULT 1,
    created_by     UUID REFERENCES users(id),
    updated_by     UUID REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_vendors_name_trgm ON vendors USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_vendors_active ON vendors (is_active, name);

CREATE TABLE IF NOT EXISTS customers (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    code           TEXT NOT NULL UNIQUE,
    name           TEXT NOT NULL,
    contact_person TEXT,
    phone          TEXT,
    email          TEXT,
    gstin          TEXT,
    address_line1  TEXT,
    address_line2  TEXT,
    city           TEXT,
    state          TEXT,
    pincode        TEXT,
    country        TEXT NOT NULL DEFAULT 'India',
    notes          TEXT,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE,
    version        INTEGER NOT NULL DEFAULT 1,
    created_by     UUID REFERENCES users(id),
    updated_by     UUID REFERENCES users(id),
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_customers_name_trgm ON customers USING gin (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS idx_customers_active ON customers (is_active, name);

-- ----------------------------------------------------------------------------
-- 5. IMMUTABLE AUDIT LOG (Append-Only enforced by trigger)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_log (
    id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    occurred_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    user_id     UUID REFERENCES users(id),
    user_email  TEXT,
    action      TEXT NOT NULL, -- CREATE, UPDATE, SKU_CHANGE, DEACTIVATE, ACTIVATE, LOGIN, LOGOUT, IMPORT_START, IMPORT_COMPLETE, CONFIG_UPDATE
    entity_type TEXT NOT NULL, -- ITEM, VENDOR, CUSTOMER, SKU_CONFIG, SKU_ATTRIBUTE, IMPORT_BATCH, USER, SESSION
    entity_id   TEXT NOT NULL,
    old_values  JSONB,
    new_values  JSONB,
    ip_address  INET,
    request_id  TEXT
);

CREATE INDEX IF NOT EXISTS idx_audit_entity ON audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_user   ON audit_log (user_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_time   ON audit_log (occurred_at DESC);

CREATE OR REPLACE FUNCTION prevent_audit_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'audit_log is append-only; % is not permitted.', TG_OP;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_log_immutable ON audit_log;
CREATE TRIGGER trg_audit_log_immutable
    BEFORE UPDATE OR DELETE ON audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_audit_mutation();

-- ----------------------------------------------------------------------------
-- 6. BULK EXCEL IMPORT (Staged, Validated, Duplicate-Checked, Background)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS import_batches (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    file_name       TEXT NOT NULL,
    stored_path     TEXT NOT NULL,
    detected_headers JSONB NOT NULL DEFAULT '[]'::jsonb,
    column_mapping  JSONB, -- { "name": "Product Name", "sku": "SKU", ... }
    status          TEXT NOT NULL DEFAULT 'UPLOADED'
                    CHECK (status IN ('UPLOADED', 'QUEUED', 'PROCESSING', 'VALIDATED', 'COMPLETED', 'COMPLETED_WITH_ERRORS', 'FAILED')),
    total_rows      INTEGER NOT NULL DEFAULT 0,
    processed_rows  INTEGER NOT NULL DEFAULT 0,
    inserted_rows   INTEGER NOT NULL DEFAULT 0,
    duplicate_rows  INTEGER NOT NULL DEFAULT 0,
    error_rows      INTEGER NOT NULL DEFAULT 0,
    error_file_path TEXT,
    error_summary   TEXT,
    auto_create_attributes BOOLEAN NOT NULL DEFAULT FALSE,
    uploaded_by     UUID REFERENCES users(id),
    started_at      TIMESTAMPTZ,
    completed_at    TIMESTAMPTZ,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_batches_status ON import_batches (status, created_at DESC);

CREATE TABLE IF NOT EXISTS import_row_errors (
    id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    batch_id      UUID NOT NULL REFERENCES import_batches(id) ON DELETE CASCADE,
    row_number    INTEGER NOT NULL,
    sku_value     TEXT,
    field_name    TEXT,
    error_type    TEXT NOT NULL CHECK (error_type IN ('VALIDATION', 'DUPLICATE_IN_FILE', 'DUPLICATE_IN_DB', 'MISSING_REFERENCE', 'SYSTEM')),
    error_message TEXT NOT NULL,
    raw_row       JSONB,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_row_errors_batch ON import_row_errors (batch_id, row_number);
