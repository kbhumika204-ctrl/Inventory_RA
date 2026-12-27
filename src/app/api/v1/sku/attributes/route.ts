import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { attributeCreateSchema } from "@/lib/validators";

const TABLE_MAP = {
  category: "sku_categories",
  subcategory: "sku_subcategories",
  gender: "sku_genders",
  color: "sku_colors",
  size: "sku_sizes",
} as const;

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "items.read");
    const [categories, subcategories, genders, colors, sizes] = await Promise.all([
      query(`SELECT id, code, name, is_active FROM sku_categories ORDER BY code ASC`),
      query(
        `SELECT s.id, s.category_id, c.name AS category_name, s.code, s.name, s.is_active
         FROM sku_subcategories s
         JOIN sku_categories c ON c.id = s.category_id
         ORDER BY c.code ASC, s.code ASC`
      ),
      query(`SELECT id, code, name, is_active FROM sku_genders ORDER BY code ASC`),
      query(`SELECT id, code, name, is_active FROM sku_colors ORDER BY code ASC`),
      query(`SELECT id, code, name, is_active FROM sku_sizes ORDER BY code ASC`),
    ]);

    return ok({
      categories: categories.rows,
      subcategories: subcategories.rows,
      genders: genders.rows,
      colors: colors.rows,
      sizes: sizes.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "sku.config");
    const body = attributeCreateSchema.parse(await req.json());

    if (body.type === "subcategory" && !body.categoryId) {
      return fail(400, "CATEGORY_REQUIRED", "A parent category is required for a subcategory.");
    }

    const table = TABLE_MAP[body.type];
    const row = await withTransaction(async (client) => {
      let inserted;
      if (body.type === "subcategory") {
        inserted = await client.query(
          `INSERT INTO sku_subcategories (category_id, code, name)
           VALUES ($1, $2, $3)
           RETURNING id, category_id, code, name, is_active`,
          [body.categoryId, body.code, body.name]
        );
      } else {
        inserted = await client.query(
          `INSERT INTO ${table} (code, name)
           VALUES ($1, $2)
           RETURNING id, code, name, is_active`,
          [body.code, body.name]
        );
      }

      const record = inserted.rows[0];
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: `SKU_${body.type.toUpperCase()}`,
          entityId: record.id,
          newValues: record,
          ipAddress: getClientIp(req),
        },
        client
      );
      return record;
    });

    return ok(row, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
