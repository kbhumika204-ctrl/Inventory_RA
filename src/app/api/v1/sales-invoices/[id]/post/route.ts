import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { applyStockMovements, refreshSalesOrderStatus } from "@/lib/inventory";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "sales.post");
    const { id } = await ctx.params;
    const allowNegative = process.env.ALLOW_NEGATIVE_STOCK === "true";

    const result = await withTransaction(async (client) => {
      const siRes = await client.query(`SELECT * FROM sales_invoices WHERE id = $1 FOR UPDATE`, [id]);
      if (siRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const si = siRes.rows[0];

      if (si.status === "POSTED") return { error: "ALREADY_POSTED" as const };
      if (si.status === "CANCELLED") return { error: "CANCELLED" as const };

      const linesRes = await client.query<{
        item_id: string;
        sku_snapshot: string;
        sales_order_line_id: string | null;
        qty: string;
      }>(
        `SELECT item_id, sku_snapshot, sales_order_line_id, qty
         FROM sales_invoice_lines
         WHERE sales_invoice_id = $1
         ORDER BY line_no ASC`,
        [id]
      );
      if (linesRes.rows.length === 0) return { error: "NO_LINES" as const };

      // Stock availability check (default: block negative stock)
      if (!allowNegative) {
        const requiredByItem = new Map<string, { sku: string; qty: number }>();
        for (const l of linesRes.rows) {
          const prev = requiredByItem.get(l.item_id);
          requiredByItem.set(l.item_id, {
            sku: l.sku_snapshot,
            qty: (prev?.qty ?? 0) + Number(l.qty),
          });
        }
        const itemIds = [...requiredByItem.keys()].sort();
        const balRes = await client.query<{ item_id: string; qty_on_hand: string }>(
          `SELECT item_id, qty_on_hand FROM stock_balances WHERE item_id = ANY($1::uuid[]) ORDER BY item_id ASC FOR UPDATE`,
          [itemIds]
        );
        const balMap = new Map(balRes.rows.map((r) => [r.item_id, Number(r.qty_on_hand)]));

        const shortages: Array<{ sku: string; required: number; available: number }> = [];
        for (const [itemId, reqInfo] of requiredByItem.entries()) {
          const available = balMap.get(itemId) ?? 0;
          if (available + 0.0001 < reqInfo.qty) {
            shortages.push({ sku: reqInfo.sku, required: reqInfo.qty, available });
          }
        }
        if (shortages.length > 0) {
          return { error: "INSUFFICIENT_STOCK" as const, shortages };
        }
      }

      const upd = await client.query(
        `UPDATE sales_invoices
         SET status = 'POSTED', posted_by = $1, posted_at = now(), updated_at = now()
         WHERE id = $2
         RETURNING *`,
        [user.id, id]
      );

      for (const l of linesRes.rows) {
        if (l.sales_order_line_id) {
          await client.query(
            `UPDATE sales_order_lines SET invoiced_qty = invoiced_qty + $1 WHERE id = $2`,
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
          movementType: "SALE_OUT",
          qtyDelta: -Math.abs(Number(l.qty)),
          unitCostInr: null,
          sourceDocType: "SALES_INVOICE",
          sourceDocId: si.id,
          sourceDocNo: si.invoice_number,
          remarks: `Sales Invoice posted`,
          userId: user.id,
        }))
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "POST",
          entityType: "SALES_INVOICE",
          entityId: si.id,
          oldValues: { status: "DRAFT" },
          newValues: { status: "POSTED", invoiceNumber: si.invoice_number, grandTotal: si.grand_total },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Sales invoice not found.");
      if (result.error === "ALREADY_POSTED") {
        return fail(409, "ALREADY_POSTED", "This sales invoice is already posted. Duplicate posting is blocked.");
      }
      if (result.error === "CANCELLED") return fail(409, "CANCELLED", "Cancelled invoices cannot be posted.");
      if (result.error === "NO_LINES") return fail(400, "NO_LINES", "Cannot post an invoice without lines.");
      return fail(
        409,
        "INSUFFICIENT_STOCK",
        "Insufficient stock for one or more items.",
        { shortages: result.shortages }
      );
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
