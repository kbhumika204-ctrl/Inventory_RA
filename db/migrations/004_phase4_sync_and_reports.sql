-- ============================================================================
-- Phase 4 Schema (Office DB): Daily One-Way Encrypted Sync Tracking
-- Main office PostgreSQL remains the single source of truth.
-- ============================================================================

CREATE TABLE IF NOT EXISTS sync_runs (
    id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trigger_type    TEXT NOT NULL DEFAULT 'SCHEDULED'
                    CHECK (trigger_type IN ('SCHEDULED', 'MANUAL', 'CATCHUP')),
    status          TEXT NOT NULL DEFAULT 'RUNNING'
                    CHECK (status IN ('RUNNING', 'SUCCEEDED', 'RECON_FAILED', 'FAILED')),
    batches_sent    INTEGER NOT NULL DEFAULT 0,
    records_sent    INTEGER NOT NULL DEFAULT 0,
    office_totals   JSONB,
    cloud_totals    JSONB,
    error_summary   TEXT,
    triggered_by    UUID REFERENCES users(id),
    started_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
    finished_at     TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sync_runs_started ON sync_runs (started_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_runs_status ON sync_runs (status, started_at DESC);

CREATE TABLE IF NOT EXISTS sync_state (
    key        TEXT PRIMARY KEY,
    value      JSONB NOT NULL,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Seed initial sync metadata row
INSERT INTO sync_state (key, value)
VALUES ('last_sync', '{"syncedAt": null, "status": "NEVER"}'::jsonb)
ON CONFLICT (key) DO NOTHING;

-- Read-only reporting performance indexes
CREATE INDEX IF NOT EXISTS idx_pi_posted_date ON purchase_invoices (invoice_date DESC) WHERE status = 'POSTED';
CREATE INDEX IF NOT EXISTS idx_si_posted_date ON sales_invoices (invoice_date DESC) WHERE status = 'POSTED';
