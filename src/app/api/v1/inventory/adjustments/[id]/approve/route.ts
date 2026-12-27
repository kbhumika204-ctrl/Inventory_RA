import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { applyStockMovements } from "@/lib/inventory";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "inventory.approve");
    const { id } = await ctx.params;

    const result = await withTransaction(async (client) => {
      const adjRes = await client.query(
        `SELECT * FROM stock_adjustments WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (adjRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const adj = adjRes.rows[0];
      if (adj.status !== "PENDING_APPROVAL") {
        return { error: "INVALID_STATE" as const, status: adj.status };
      }

      const linesRes = await client.query<{
        item_id: string;
        qty_delta: string;
        unit_cost_inr: string | null;
        remarks: string | null;
      }>(
        `SELECT item_id, qty_delta, unit_cost_inr, remarks
         FROM stock_adjustment_lines
         WHERE adjustment_id = $1`,
        [id]
      );

      const upd = await client.query(
        `UPDATE stock_adjustments
         SET status = 'POSTED', approved_by = $1, posted_at = now()
         WHERE id = $2
         RETURNING *`,
        [user.id, id]
      );

      await applyStockMovements(
        client,
        linesRes.rows.map((l) => ({
          itemId: l.item_id,
          movementType: adj.adj_type,
          qtyDelta: Number(l.qty_delta),
          unitCostInr: l.unit_cost_inr !== null ? Number(l.unit_cost_inr) : null,
          sourceDocType: "STOCK_ADJUSTMENT",
          sourceDocId: adj.id,
          sourceDocNo: adj.adj_number,
          remarks: l.remarks || adj.reason,
          userId: user.id,
        }))
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "APPROVE",
          entityType: "STOCK_ADJUSTMENT",
          entityId: adj.id,
          oldValues: { status: "PENDING_APPROVAL" },
          newValues: { status: "POSTED", adjNumber: adj.adj_number, adjType: adj.adj_type },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Adjustment not found.");
      return fail(409, "INVALID_STATE", `Adjustment is already ${result.status}.`);
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
