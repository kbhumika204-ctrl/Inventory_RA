import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "audit.read");
    const [stateRes, runsRes] = await Promise.all([
      query(`SELECT value, updated_at FROM sync_state WHERE key = 'last_sync' LIMIT 1`),
      query(
        `SELECT id, trigger_type, status, batches_sent, records_sent,
                office_totals, cloud_totals, error_summary, started_at, finished_at
         FROM sync_runs
         ORDER BY started_at DESC
         LIMIT 25`
      ),
    ]);

    return ok({
      lastSync: stateRes.rows[0]?.value ?? { syncedAt: null, status: "NEVER" },
      runs: runsRes.rows,
      cloudConfigured: Boolean(process.env.CLOUD_SYNC_URL && process.env.CLOUD_SYNC_SECRET),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
