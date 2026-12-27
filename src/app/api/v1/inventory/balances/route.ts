import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "inventory.read");
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
    const filter = req.nextUrl.searchParams.get("filter") || "all"; // all | in_stock | zero | negative
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? 50), 1), 100);

    const where: string[] = [];
    const params: unknown[] = [];

    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(i.sku ILIKE ${p} OR i.name ILIKE ${p})`);
    }
    if (filter === "in_stock") where.push(`COALESCE(sb.qty_on_hand, 0) > 0`);
    if (filter === "zero") where.push(`COALESCE(sb.qty_on_hand, 0) = 0`);
    if (filter === "negative") where.push(`COALESCE(sb.qty_on_hand, 0) < 0`);

    params.push(limit);
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const [rowsRes, totalsRes] = await Promise.all([
      query(
        `SELECT
           i.id AS item_id, i.sku, i.name, i.unit_of_measure, i.hsn_code, i.gst_rate,
           c.name AS category_name, cl.name AS color_name, sz.name AS size_name,
           COALESCE(sb.qty_on_hand, 0) AS qty_on_hand,
           COALESCE(sb.avg_cost_inr, 0) AS avg_cost_inr,
           ROUND(COALESCE(sb.qty_on_hand, 0) * COALESCE(sb.avg_cost_inr, 0), 2) AS stock_value_inr,
           sb.updated_at AS last_updated_at,
           COALESCE(agg.opening_qty, 0) AS opening_qty,
           COALESCE(agg.purchase_qty, 0) AS purchase_qty,
           COALESCE(agg.sale_qty, 0) AS sale_qty,
           COALESCE(agg.return_qty, 0) AS return_qty,
           COALESCE(agg.adj_qty, 0) AS adj_qty
         FROM items i
         JOIN sku_categories c ON c.id = i.category_id
         LEFT JOIN sku_colors cl ON cl.id = i.color_id
         LEFT JOIN sku_sizes sz ON sz.id = i.size_id
         LEFT JOIN stock_balances sb ON sb.item_id = i.id
         LEFT JOIN LATERAL (
           SELECT
             SUM(qty_delta) FILTER (WHERE movement_type = 'OPENING') AS opening_qty,
             SUM(qty_delta) FILTER (WHERE movement_type IN ('PURCHASE_IN', 'PURCHASE_CANCEL')) AS purchase_qty,
             SUM(qty_delta) FILTER (WHERE movement_type IN ('SALE_OUT', 'SALE_CANCEL')) AS sale_qty,
             SUM(qty_delta) FILTER (WHERE movement_type IN ('RETURN_IN', 'RETURN_OUT')) AS return_qty,
             SUM(qty_delta) FILTER (WHERE movement_type IN ('ADJUSTMENT', 'ADJ_CANCEL')) AS adj_qty
           FROM stock_ledger sl
           WHERE sl.item_id = i.id
         ) agg ON TRUE
         ${whereClause}
         ORDER BY COALESCE(sb.qty_on_hand, 0) DESC, i.sku ASC
         LIMIT $${params.length}`,
        params
      ),
      query(`
        SELECT
          COUNT(*) FILTER (WHERE qty_on_hand > 0)::int AS in_stock_skus,
          COALESCE(SUM(qty_on_hand), 0) AS total_units,
          ROUND(COALESCE(SUM(qty_on_hand * avg_cost_inr), 0), 2) AS total_valuation_inr
        FROM stock_balances
      `),
    ]);

    return ok(rowsRes.rows, { totals: totalsRes.rows[0] });
  } catch (err) {
    return handleApiError(err);
  }
}
