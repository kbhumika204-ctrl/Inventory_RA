import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { skuChangeSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "items.sku_change");
    const { id } = await ctx.params;
    const body = skuChangeSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const prevRes = await client.query(`SELECT id, sku FROM items WHERE id = $1 FOR UPDATE`, [id]);
      if (prevRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const oldSku = prevRes.rows[0].sku as string;
      if (oldSku === body.newSku) return { error: "UNCHANGED" as const };

      const upd = await client.query(
        `UPDATE items
         SET sku = $1, version = version + 1, updated_by = $2, updated_at = now()
         WHERE id = $3
         RETURNING id, sku, name, version`,
        [body.newSku, user.id, id]
      );

      await client.query(
        `INSERT INTO sku_history (item_id, old_sku, new_sku, reason, changed_by)
         VALUES ($1, $2, $3, $4, $5)`,
        [id, oldSku, body.newSku, body.reason, user.id]
      );

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "SKU_CHANGE",
          entityType: "ITEM",
          entityId: id,
          oldValues: { sku: oldSku },
          newValues: { sku: body.newSku, reason: body.reason },
          ipAddress: getClientIp(req),
        },
        client
      );

      return { row: upd.rows[0] };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Item not found.");
      return fail(400, "SKU_UNCHANGED", "New SKU matches the current SKU.");
    }

    return ok(result.row);
  } catch (err) {
    return handleApiError(err);
  }
}
