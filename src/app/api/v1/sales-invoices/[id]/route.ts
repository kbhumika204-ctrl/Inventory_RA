import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError, ok } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "sales.read");
    const { id } = await ctx.params;

    const siRes = await query(
      `SELECT si.*, c.code AS customer_code, c.name AS customer_name, c.gstin AS customer_gstin,
              c.address_line1, c.city, c.state, c.pincode, so.so_number
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       LEFT JOIN sales_orders so ON so.id = si.sales_order_id
       WHERE si.id = $1`,
      [id]
    );
    if (siRes.rowCount === 0) return fail(404, "NOT_FOUND", "Sales invoice not found.");

    const [lines, movements] = await Promise.all([
      query(`SELECT * FROM sales_invoice_lines WHERE sales_invoice_id = $1 ORDER BY line_no ASC`, [id]),
      query(
        `SELECT id, item_id, movement_type, qty_delta, movement_date
         FROM stock_ledger
         WHERE source_doc_type = 'SALES_INVOICE' AND source_doc_id = $1
         ORDER BY id ASC`,
        [id]
      ),
    ]);

    return ok({ invoice: siRes.rows[0], lines: lines.rows, stockMovements: movements.rows });
  } catch (err) {
    return handleApiError(err);
  }
}
