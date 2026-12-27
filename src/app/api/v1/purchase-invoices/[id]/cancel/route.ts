import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { cancelDocumentSchema } from "@/lib/validators";
import { applyStockMovements, refreshPurchaseOrderStatus } from "@/lib/inventory";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "purchase.cancel");
    const { id } = await ctx.params;
    const body = cancelDocumentSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const piRes = await client.query(
        `SELECT * FROM purchase_invoices WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (piRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const pi = piRes.rows[0];

      if (pi.status === "CANCELLED") return { error: "ALREADY_CANCELLED" as const };

      const wasPosted = pi.status === "POSTED";

      const upd = await client.query(
        `UPDATE purchase_invoices
         SET status = 'CANCELLED', cancel_reason = $1, cancelled_by = $2,
             cancelled_at = now(), updated_at = now()
         WHERE id = $3
         RETURNING *`,
        [body.reason, user.id, id]
      );

      if (wasPosted) {
        const linesRes = await client.query<{
          item_id: string;
          purchase_order_line_id: string | null;
          qty: string;
          unit_cost_inr: string;
        }>(
          `SELECT item_id, purchase_order_line_id, qty, unit_cost_inr
           FROM purchase_invoice_lines
           WHERE purchase_invoice_id = $1`,
          [id]
        );

        // Reverse PO received quantities
        for (const l of linesRes.rows) {
          if (l.purchase_order_line_id) {
            await client.query(
              `UPDATE purchase_order_lines
               SET received_qty = GREATEST(0, received_qty - $1)
               WHERE id = $2`,
              [Number(l.qty), l.purchase_order_line_id]
            );
          }
        }
        if (pi.purchase_order_id) {
          await refreshPurchaseOrderStatus(client, pi.purchase_order_id);
        }

        // Append immutable reversal entries to stock_ledger
        await applyStockMovements(
          client,
          linesRes.rows.map((l) => ({
            itemId: l.item_id,
            movementType: "PURCHASE_CANCEL",
            qtyDelta: -Math.abs(Number(l.qty)),
            unitCostInr: Number(l.unit_cost_inr),
            sourceDocType: "PURCHASE_INVOICE",
            sourceDocId: pi.id,
            sourceDocNo: pi.invoice_number,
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
          entityType: "PURCHASE_INVOICE",
          entityId: pi.id,
          oldValues: { status: pi.status },
          newValues: { status: "CANCELLED", reason: body.reason, stockReversed: wasPosted },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Purchase invoice not found.");
      return fail(409, "ALREADY_CANCELLED", "This purchase invoice is already cancelled.");
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
