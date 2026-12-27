import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError, ok } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "sales.read");
    const { id } = await ctx.params;

    const soRes = await query(
      `SELECT so.*, c.code AS customer_code, c.name AS customer_name, c.gstin AS customer_gstin
       FROM sales_orders so
       JOIN customers c ON c.id = so.customer_id
       WHERE so.id = $1`,
      [id]
    );
    if (soRes.rowCount === 0) return fail(404, "NOT_FOUND", "Sales order not found.");

    const linesRes = await query(
      `SELECT l.*, COALESCE(sb.qty_on_hand, 0) AS available_stock
       FROM sales_order_lines l
       LEFT JOIN stock_balances sb ON sb.item_id = l.item_id
       WHERE l.sales_order_id = $1
       ORDER BY l.line_no ASC`,
      [id]
    );

    return ok({ so: soRes.rows[0], lines: linesRes.rows });
  } catch (err) {
    return handleApiError(err);
  }
}
