import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { stockAdjustmentCreateSchema } from "@/lib/validators";
import { nextDocumentNumber } from "@/lib/inventory";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "inventory.read");
    const status = req.nextUrl.searchParams.get("status") || "all";

    const where = status !== "all" ? `WHERE sa.status = $1` : "";
    const params = status !== "all" ? [status] : [];

    const res = await query(
      `SELECT
         sa.*,
         ur.full_name AS requested_by_name,
         ua.full_name AS approved_by_name,
         (SELECT COUNT(*)::int FROM stock_adjustment_lines l WHERE l.adjustment_id = sa.id) AS line_count,
         (SELECT COALESCE(SUM(l.qty_delta), 0) FROM stock_adjustment_lines l WHERE l.adjustment_id = sa.id) AS total_qty_delta
       FROM stock_adjustments sa
       LEFT JOIN users ur ON ur.id = sa.requested_by
       LEFT JOIN users ua ON ua.id = sa.approved_by
       ${where}
       ORDER BY sa.created_at DESC
       LIMIT 100`,
      params
    );

    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "inventory.request");
    const body = stockAdjustmentCreateSchema.parse(await req.json());

    const created = await withTransaction(async (client) => {
      const adjNumber = await nextDocumentNumber(client, "ADJ", body.adjDate);

      const adjRes = await client.query(
        `INSERT INTO stock_adjustments (
           adj_number, adj_date, adj_type, reason, reference_doc_no,
           status, requested_by
         ) VALUES ($1,$2,$3,$4,$5,'PENDING_APPROVAL',$6)
         RETURNING *`,
        [
          adjNumber,
          body.adjDate,
          body.adjType,
          body.reason,
          body.referenceDocNo ?? null,
          user.id,
        ]
      );
      const adj = adjRes.rows[0];

      for (const l of body.lines) {
        // Normalize sign automatically for RETURN_IN (+) and RETURN_OUT (-)
        let delta = Number(l.qtyDelta);
        if (body.adjType === "RETURN_IN") delta = Math.abs(delta);
        if (body.adjType === "RETURN_OUT") delta = -Math.abs(delta);
        if (body.adjType === "OPENING") delta = Math.abs(delta);

        await client.query(
          `INSERT INTO stock_adjustment_lines (adjustment_id, item_id, qty_delta, unit_cost_inr, remarks)
           VALUES ($1,$2,$3,$4,$5)`,
          [adj.id, l.itemId, delta, l.unitCostInr ?? null, l.remarks ?? null]
        );
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "STOCK_ADJUSTMENT",
          entityId: adj.id,
          newValues: { adjNumber, adjType: body.adjType, reason: body.reason, status: "PENDING_APPROVAL" },
          ipAddress: getClientIp(req),
        },
        client
      );

      // Stock does NOT change until approved!
      return adj;
    });

    return ok(created, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
