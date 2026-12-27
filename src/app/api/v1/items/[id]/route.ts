import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { itemUpdateSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "items.read");
    const { id } = await ctx.params;

    const itemRes = await query(
      `SELECT
         i.*,
         c.code AS category_code, c.name AS category_name,
         sc.name AS subcategory_name,
         g.code AS gender_code, g.name AS gender_name,
         cl.code AS color_code, cl.name AS color_name,
         sz.code AS size_code, sz.name AS size_name
       FROM items i
       JOIN sku_categories c ON c.id = i.category_id
       LEFT JOIN sku_subcategories sc ON sc.id = i.subcategory_id
       LEFT JOIN sku_genders g ON g.id = i.gender_id
       LEFT JOIN sku_colors cl ON cl.id = i.color_id
       LEFT JOIN sku_sizes sz ON sz.id = i.size_id
       WHERE i.id = $1`,
      [id]
    );

    if (itemRes.rowCount === 0) {
      return fail(404, "NOT_FOUND", "Item not found.");
    }

    const [photos, history] = await Promise.all([
      query(
        `SELECT id, original_name, mime_type, file_size_bytes, is_primary, created_at
         FROM item_photos WHERE item_id = $1 ORDER BY is_primary DESC, created_at DESC`,
        [id]
      ),
      query(
        `SELECT h.id, h.old_sku, h.new_sku, h.reason, h.changed_at, u.full_name AS changed_by_name
         FROM sku_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.item_id = $1
         ORDER BY h.changed_at DESC`,
        [id]
      ),
    ]);

    return ok({
      item: itemRes.rows[0],
      photos: photos.rows,
      skuHistory: history.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "items.write");
    const { id } = await ctx.params;
    const body = itemUpdateSchema.parse(await req.json());

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query(`SELECT * FROM items WHERE id = $1 FOR UPDATE`, [id]);
      if (prevRes.rowCount === 0) {
        return { error: "NOT_FOUND" as const };
      }
      const prev = prevRes.rows[0];
      if (prev.version !== body.version) {
        return { error: "VERSION_CONFLICT" as const };
      }

      const res = await client.query(
        `UPDATE items
         SET name = COALESCE($1, name),
             description = CASE WHEN $2::boolean THEN $3 ELSE description END,
             legacy_code = CASE WHEN $4::boolean THEN $5 ELSE legacy_code END,
             subcategory_id = CASE WHEN $6::boolean THEN $7::uuid ELSE subcategory_id END,
             hsn_code = CASE WHEN $8::boolean THEN $9 ELSE hsn_code END,
             gst_rate = COALESCE($10, gst_rate),
             unit_of_measure = COALESCE($11, unit_of_measure),
             is_active = COALESCE($12, is_active),
             approval_status = COALESCE($13, approval_status),
             version = version + 1,
             updated_by = $14,
             updated_at = now()
         WHERE id = $15
         RETURNING *`,
        [
          body.name ?? null,
          body.description !== undefined,
          body.description ?? null,
          body.legacyCode !== undefined,
          body.legacyCode ?? null,
          body.subcategoryId !== undefined,
          body.subcategoryId ?? null,
          body.hsnCode !== undefined,
          body.hsnCode ?? null,
          body.gstRate ?? null,
          body.unitOfMeasure ?? null,
          body.isActive ?? null,
          body.approvalStatus ?? null,
          user.id,
          id,
        ]
      );

      const next = res.rows[0];
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "UPDATE",
          entityType: "ITEM",
          entityId: id,
          oldValues: prev,
          newValues: next,
          ipAddress: getClientIp(req),
        },
        client
      );
      return { row: next };
    });

    if ("error" in updated) {
      if (updated.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "Item not found.");
      return fail(409, "VERSION_CONFLICT", "This item was modified by another user. Reload and retry.");
    }

    return ok(updated.row);
  } catch (err) {
    return handleApiError(err);
  }
}
