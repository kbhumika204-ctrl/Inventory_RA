import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "items.read");

    const [
      itemsRes,
      inventoryRes,
      purchaseRes,
      salesRes,
      trendRes,
      movementRes,
      recentRes,
      syncRes,
    ] = await Promise.all([
      query(`
        SELECT COUNT(*)::int AS total_products,
               COUNT(*) FILTER (WHERE is_active = TRUE)::int AS active_products
        FROM items
      `),
      query(`
        SELECT COALESCE(SUM(qty_on_hand), 0) AS total_units,
               ROUND(COALESCE(SUM(qty_on_hand * avg_cost_inr), 0), 2) AS inventory_value_inr
        FROM stock_balances
      `).catch(() => ({ rows: [{ total_units: 0, inventory_value_inr: 0 }] })),
      query(`
        SELECT COUNT(*)::int AS invoice_count,
               COALESCE(SUM(grand_total_inr), 0) AS total_inr
        FROM purchase_invoices WHERE status = 'POSTED'
      `).catch(() => ({ rows: [{ invoice_count: 0, total_inr: 0 }] })),
      query(`
        SELECT COUNT(*)::int AS invoice_count,
               COALESCE(SUM(grand_total), 0) AS total_inr
        FROM sales_invoices WHERE status = 'POSTED'
      `).catch(() => ({ rows: [{ invoice_count: 0, total_inr: 0 }] })),
      query(`
        SELECT d::date::text AS day,
               COALESCE((SELECT SUM(grand_total_inr) FROM purchase_invoices WHERE status = 'POSTED' AND invoice_date = d::date), 0) AS purchases,
               COALESCE((SELECT SUM(grand_total) FROM sales_invoices WHERE status = 'POSTED' AND invoice_date = d::date), 0) AS sales
        FROM generate_series(CURRENT_DATE - INTERVAL '13 days', CURRENT_DATE, INTERVAL '1 day') d
        ORDER BY d ASC
      `).catch(() => ({ rows: [] })),
      query(`
        SELECT movement_type, SUM(ABS(qty_delta)) AS volume
        FROM stock_ledger
        GROUP BY movement_type
        ORDER BY volume DESC
        LIMIT 8
      `).catch(() => ({ rows: [] })),
      query(`
        (SELECT 'PURCHASE' AS kind, invoice_number AS doc_no, invoice_date AS doc_date, grand_total_inr AS amount, status
         FROM purchase_invoices ORDER BY created_at DESC LIMIT 5)
        UNION ALL
        (SELECT 'SALES' AS kind, invoice_number AS doc_no, invoice_date AS doc_date, grand_total AS amount, status
         FROM sales_invoices ORDER BY created_at DESC LIMIT 5)
        ORDER BY doc_date DESC
        LIMIT 8
      `).catch(() => ({ rows: [] })),
      query(`SELECT value FROM sync_state WHERE key = 'last_sync' LIMIT 1`).catch(() => ({
        rows: [{ value: { syncedAt: null, status: "NEVER" } }],
      })),
    ]);

    return ok({
      products: itemsRes.rows[0],
      inventory: inventoryRes.rows[0],
      purchases: purchaseRes.rows[0],
      sales: salesRes.rows[0],
      trend: trendRes.rows,
      movements: movementRes.rows,
      recentTransactions: recentRes.rows,
      lastSync: syncRes.rows[0]?.value ?? { syncedAt: null, status: "NEVER" },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
