import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { cancelDocumentSchema } from "@/lib/validators";
import { applyStockMovements, refreshSalesOrderStatus } from "@/lib/inventory";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "sales.cancel");
    const { id } = await ctx.params;
    const body = cancelDocumentSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const siRes = await client.query(`SELECT * FROM sales_invoices WHERE id = $1 FOR UPDATE`, [id]);
      if (siRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const si = siRes.rows[0];
      if (si.status === "CANCELLED") return { error: "ALREADY_CANCELLED" as const };

      const wasPosted = si.status === "POSTED";

      const upd = await client.query(
        `UPDATE sales_invoices
         SET status = 'CANCELLED', cancel_reason = $1, cancelled_by = $2,
             cancelled_at = now(), updated_at = now()
         WHERE id = $3
         RETURNING *`,
        [body.reason, user.id, id]
      );

      if (wasPosted) {
        const linesRes = await client.query<{
          item_id: string;
          sales_order_line_id: string | null;
          qty: string;
        }>(
          `SELECT item_id, sales_order_line_id, qty FROM sales_invoice_lines WHERE sales_invoice_id = $1`,
          [id]
        );

        for (const l of linesRes.rows) {
          if (l.sales_order_line_id) {
            await client.query(
              `UPDATE sales_order_lines SET invoiced_qty = GREATEST(0, invoiced_qty - $1) WHERE id = $2`,
              [Number(l.qty), l.sales_order_line_id]
            );
          }
        }
        if (si.sales_order_id) {
          await refreshSalesOrderStatus(client, si.sales_order_id);
        }

        await applyStockMovements(
          client,
          linesRes.rows.map((l) => ({
            itemId: l.item_id,
            movementType: "SALE_CANCEL",
            qtyDelta: Math.abs(Number(l.qty)),
            unitCostInr: null,
            sourceDocType: "SALES_INVOICE",
            sourceDocId: si.id,
            sourceDocNo: si.invoice_number,
            remarks: `Cancelled: ${body.reason}`,
            userId: user.id,
          }))
        );
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CANCEL",
          entityType: "SALES_INVOICE",
          entityId: si.id,
          oldValues: { status: si.status },
          newValues: { status: "CANCELLED", reason: body.reason, stockReversed: wasPosted },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Sales invoice not found.");
      return fail(409, "ALREADY_CANCELLED", "This sales invoice is already cancelled.");
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
