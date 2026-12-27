import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { applyStockMovements, refreshPurchaseOrderStatus } from "@/lib/inventory";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "purchase.post");
    const { id } = await ctx.params;

    const result = await withTransaction(async (client) => {
      const piRes = await client.query(
        `SELECT * FROM purchase_invoices WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (piRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const pi = piRes.rows[0];

      // Prevent duplicate posting strictly
      if (pi.status === "POSTED") {
        return { error: "ALREADY_POSTED" as const, invoice: pi };
      }
      if (pi.status === "CANCELLED") {
        return { error: "CANCELLED" as const };
      }

      const linesRes = await client.query<{
        id: string;
        item_id: string;
        purchase_order_line_id: string | null;
        qty: string;
        unit_cost_inr: string;
      }>(
        `SELECT id, item_id, purchase_order_line_id, qty, unit_cost_inr
         FROM purchase_invoice_lines
         WHERE purchase_invoice_id = $1
         ORDER BY line_no ASC`,
        [id]
      );
      if (linesRes.rows.length === 0) {
        return { error: "NO_LINES" as const };
      }

      // Check vendor invoice total mismatch if captured
      if (pi.vendor_invoice_total !== null) {
        const diff = Math.abs(Number(pi.grand_total) - Number(pi.vendor_invoice_total));
        if (diff > 1.0) {
          return {
            error: "TOTAL_MISMATCH" as const,
            diff: Number(diff.toFixed(2)),
          };
        }
      }

      // Update status to POSTED first (subsequent mutations are blocked by trigger)
      const upd = await client.query(
        `UPDATE purchase_invoices
         SET status = 'POSTED', posted_by = $1, posted_at = now(), updated_at = now()
         WHERE id = $2
         RETURNING *`,
        [user.id, id]
      );

      // Update PO line received quantities for partial deliveries
      for (const l of linesRes.rows) {
        if (l.purchase_order_line_id) {
          await client.query(
            `UPDATE purchase_order_lines
             SET received_qty = received_qty + $1
             WHERE id = $2`,
            [Number(l.qty), l.purchase_order_line_id]
          );
        }
      }
      if (pi.purchase_order_id) {
        await refreshPurchaseOrderStatus(client, pi.purchase_order_id);
      }

      // Post immutable stock ledger entries & atomically update stock_balances
      await applyStockMovements(
        client,
        linesRes.rows.map((l) => ({
          itemId: l.item_id,
          movementType: "PURCHASE_IN",
          qtyDelta: Number(l.qty),
          unitCostInr: Number(l.unit_cost_inr),
          sourceDocType: "PURCHASE_INVOICE",
          sourceDocId: pi.id,
          sourceDocNo: pi.invoice_number,
          remarks: `Vendor Inv: ${pi.vendor_invoice_no}`,
          userId: user.id,
        }))
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "POST",
          entityType: "PURCHASE_INVOICE",
          entityId: pi.id,
          oldValues: { status: "DRAFT" },
          newValues: {
            status: "POSTED",
            invoiceNumber: pi.invoice_number,
            grandTotalInr: pi.grand_total_inr,
            lineCount: linesRes.rows.length,
          },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Purchase invoice not found.");
      if (result.error === "ALREADY_POSTED") {
        return fail(409, "ALREADY_POSTED", "This purchase invoice is already posted. Duplicate posting is blocked.");
      }
      if (result.error === "CANCELLED") {
        return fail(409, "CANCELLED", "Cancelled invoices cannot be posted.");
      }
      if (result.error === "NO_LINES") {
        return fail(400, "NO_LINES", "Cannot post an invoice without product lines.");
      }
      return fail(
        400,
        "TOTAL_MISMATCH",
        `Calculated total differs from vendor invoice total by ${result.diff}. Verify discounts or other charges.`
      );
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
