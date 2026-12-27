import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { stockAdjustmentRejectSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "inventory.approve");
    const { id } = await ctx.params;
    const body = stockAdjustmentRejectSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const adjRes = await client.query(
        `SELECT * FROM stock_adjustments WHERE id = $1 FOR UPDATE`,
        [id]
      );
      if (adjRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const adj = adjRes.rows[0];
      if (adj.status !== "PENDING_APPROVAL") return { error: "INVALID_STATE" as const };

      const upd = await client.query(
        `UPDATE stock_adjustments
         SET status = 'REJECTED', approved_by = $1, rejection_reason = $2
         WHERE id = $3
         RETURNING *`,
        [user.id, body.rejectionReason, id]
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "REJECT",
          entityType: "STOCK_ADJUSTMENT",
          entityId: adj.id,
          oldValues: { status: "PENDING_APPROVAL" },
          newValues: { status: "REJECTED", reason: body.rejectionReason },
          ipAddress: getClientIp(req),
        },
        client
      );
      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Adjustment not found.");
      return fail(409, "INVALID_STATE", "Only pending adjustments can be rejected.");
    }
    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
