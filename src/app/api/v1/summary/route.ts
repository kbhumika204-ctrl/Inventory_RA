import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "items.read");
    const [itemsAgg, vendorsAgg, customersAgg, importsAgg, skuCfg] = await Promise.all([
      query(`
        SELECT
          COUNT(*)::int AS total_items,
          COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_items,
          COUNT(*) FILTER (WHERE is_active = FALSE)::int AS inactive_items,
          COUNT(*) FILTER (WHERE approval_status = 'PENDING')::int AS pending_approval
        FROM items
      `),
      query(`SELECT COUNT(*)::int AS total_vendors FROM vendors WHERE is_active = TRUE`),
      query(`SELECT COUNT(*)::int AS total_customers FROM customers WHERE is_active = TRUE`),
      query(`
        SELECT id, file_name, status, total_rows, processed_rows, inserted_rows,
               duplicate_rows, error_rows, created_at
        FROM import_batches
        ORDER BY created_at DESC
        LIMIT 5
      `),
      query(`SELECT name, is_confirmed, series_style, series_scope FROM sku_configs WHERE is_active = TRUE LIMIT 1`),
    ]);

    return ok({
      items: itemsAgg.rows[0],
      totalVendors: vendorsAgg.rows[0].total_vendors,
      totalCustomers: customersAgg.rows[0].total_customers,
      recentImports: importsAgg.rows,
      skuConfig: skuCfg.rows[0] ?? null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
