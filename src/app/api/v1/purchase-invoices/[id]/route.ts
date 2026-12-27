import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError, ok } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "purchase.read");
    const { id } = await ctx.params;

    const piRes = await query(
      `SELECT pi.*, v.code AS vendor_code, v.name AS vendor_name, v.gstin AS vendor_gstin,
              po.po_number, u.full_name AS posted_by_name, uc.full_name AS cancelled_by_name
       FROM purchase_invoices pi
       JOIN vendors v ON v.id = pi.vendor_id
       LEFT JOIN purchase_orders po ON po.id = pi.purchase_order_id
       LEFT JOIN users u ON u.id = pi.posted_by
       LEFT JOIN users uc ON uc.id = pi.cancelled_by
       WHERE pi.id = $1`,
      [id]
    );
    if (piRes.rowCount === 0) return fail(404, "NOT_FOUND", "Purchase invoice not found.");

    const [lines, charges, movements] = await Promise.all([
      query(
        `SELECT * FROM purchase_invoice_lines WHERE purchase_invoice_id = $1 ORDER BY line_no ASC`,
        [id]
      ),
      query(`SELECT * FROM purchase_invoice_charges WHERE purchase_invoice_id = $1`, [id]),
      query(
        `SELECT id, item_id, movement_type, qty_delta, unit_cost_inr, movement_date
         FROM stock_ledger
         WHERE source_doc_type = 'PURCHASE_INVOICE' AND source_doc_id = $1
         ORDER BY id ASC`,
        [id]
      ),
    ]);

    return ok({
      invoice: piRes.rows[0],
      lines: lines.rows,
      charges: charges.rows,
      stockMovements: movements.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
