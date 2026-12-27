import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { cancelDocumentSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "purchase.read");
    const { id } = await ctx.params;

    const poRes = await query(
      `SELECT po.*, v.code AS vendor_code, v.name AS vendor_name, v.gstin AS vendor_gstin
       FROM purchase_orders po
       JOIN vendors v ON v.id = po.vendor_id
       WHERE po.id = $1`,
      [id]
    );
    if (poRes.rowCount === 0) return fail(404, "NOT_FOUND", "Purchase order not found.");

    const [lines, charges, invoices] = await Promise.all([
      query(
        `SELECT * FROM purchase_order_lines WHERE purchase_order_id = $1 ORDER BY line_no ASC`,
        [id]
      ),
      query(`SELECT * FROM purchase_order_charges WHERE purchase_order_id = $1`, [id]),
      query(
        `SELECT id, invoice_number, vendor_invoice_no, invoice_date, grand_total, grand_total_inr, status
         FROM purchase_invoices WHERE purchase_order_id = $1 ORDER BY created_at DESC`,
        [id]
      ),
    ]);

    return ok({
      po: poRes.rows[0],
      lines: lines.rows,
      charges: charges.rows,
      invoices: invoices.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest, ctx: RouteContext) {
  // Cancel an open PO (only if no posted invoices exist against it)
  try {
    const user = await requirePermission(req, "purchase.cancel");
    const { id } = await ctx.params;
    const body = cancelDocumentSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const poRes = await client.query(`SELECT * FROM purchase_orders WHERE id = $1 FOR UPDATE`, [id]);
      if (poRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const po = poRes.rows[0];
      if (po.status === "CANCELLED" || po.status === "CLOSED") {
        return { error: "INVALID_STATE" as const };
      }

      const postedInv = await client.query(
        `SELECT 1 FROM purchase_invoices WHERE purchase_order_id = $1 AND status = 'POSTED' LIMIT 1`,
        [id]
      );
      if ((postedInv.rowCount ?? 0) > 0) {
        return { error: "HAS_POSTED_INVOICES" as const };
      }

      const upd = await client.query(
        `UPDATE purchase_orders SET status = 'CANCELLED', updated_by = $1, updated_at = now()
         WHERE id = $2 RETURNING *`,
        [user.id, id]
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CANCEL",
          entityType: "PURCHASE_ORDER",
          entityId: id,
          oldValues: { status: po.status },
          newValues: { status: "CANCELLED", reason: body.reason },
          ipAddress: getClientIp(req),
        },
        client
      );
      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Purchase order not found.");
      if (result.error === "HAS_POSTED_INVOICES") {
        return fail(409, "HAS_POSTED_INVOICES", "Cancel posted purchase invoices before cancelling this PO.");
      }
      return fail(409, "INVALID_STATE", "Purchase order cannot be cancelled in its current status.");
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
