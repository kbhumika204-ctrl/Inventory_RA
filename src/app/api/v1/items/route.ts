import type { PoolClient } from "pg";
import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { itemCreateSchema } from "@/lib/validators";
import { allocateNextSku, getActiveSkuConfig } from "@/lib/sku-engine";

async function findOrCreateAttr(
  client: PoolClient,
  table: "sku_categories" | "sku_genders" | "sku_colors" | "sku_sizes",
  padLength: number,
  rawName: string | null | undefined,
  existingId: string | null | undefined
): Promise<{ id: string; code: string } | null> {
  if (existingId) {
    const r = await client.query<{ id: string; code: string }>(
      `SELECT id, code FROM ${table} WHERE id = $1 LIMIT 1`,
      [existingId]
    );
    return r.rows[0] ?? null;
  }
  const clean = (rawName ?? "").trim();
  if (!clean) return null;

  const existing = await client.query<{ id: string; code: string }>(
    `SELECT id, code FROM ${table} WHERE LOWER(name) = LOWER($1) OR LOWER(code) = LOWER($1) LIMIT 1`,
    [clean]
  );
  if (existing.rows[0]) return existing.rows[0];

  // Auto-generate next clean numeric code (e.g. "01", "02" or "100", "101")
  const countRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM ${table}`);
  let seq = Number(countRes.rows[0].cnt) + 1;
  for (let i = 0; i < 50; i++) {
    const code = padLength === 3 ? String(seq * 100 > 999 ? seq : seq * 100).padStart(3, "0") : String(seq).padStart(padLength, "0");
    try {
      const inserted = await client.query<{ id: string; code: string }>(
        `INSERT INTO ${table} (code, name) VALUES ($1, $2)
         ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name
         RETURNING id, code`,
        [code, clean]
      );
      return inserted.rows[0];
    } catch {
      seq++;
    }
  }
  throw new Error(`Could not auto-assign code for "${clean}" in ${table}.`);
}

async function findOrCreateSubcategory(
  client: PoolClient,
  categoryId: string,
  rawName: string | null | undefined,
  existingId: string | null | undefined
): Promise<string | null> {
  if (existingId) return existingId;
  const clean = (rawName ?? "").trim();
  if (!clean) return null;

  const existing = await client.query<{ id: string }>(
    `SELECT id FROM sku_subcategories WHERE category_id = $1 AND LOWER(name) = LOWER($2) LIMIT 1`,
    [categoryId, clean]
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const countRes = await client.query<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM sku_subcategories WHERE category_id = $1`,
    [categoryId]
  );
  const code = String(Number(countRes.rows[0].cnt) + 1).padStart(2, "0");
  const inserted = await client.query<{ id: string }>(
    `INSERT INTO sku_subcategories (category_id, code, name)
     VALUES ($1, $2, $3)
     ON CONFLICT (category_id, name) DO UPDATE SET name = EXCLUDED.name
     RETURNING id`,
    [categoryId, code, clean]
  );
  return inserted.rows[0].id;
}

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "items.read");
    const sp = req.nextUrl.searchParams;

    const q = (sp.get("q") ?? "").trim();
    const categoryId = sp.get("categoryId") || null;
    const subcategoryId = sp.get("subcategoryId") || null;
    const genderId = sp.get("genderId") || null;
    const colorId = sp.get("colorId") || null;
    const sizeId = sp.get("sizeId") || null;
    const status = sp.get("status") || "all"; // all | active | inactive
    const approval = sp.get("approval") || "all";
    const limit = Math.min(Math.max(Number(sp.get("limit") ?? 50), 1), 100);
    const cursorSku = sp.get("cursorSku") || null;
    const cursorId = sp.get("cursorId") || null;

    const where: string[] = [];
    const params: unknown[] = [];

    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(i.sku ILIKE ${p} OR i.name ILIKE ${p} OR COALESCE(i.legacy_code, '') ILIKE ${p} OR COALESCE(i.hsn_code, '') ILIKE ${p})`);
    }
    if (categoryId) {
      params.push(categoryId);
      where.push(`i.category_id = $${params.length}`);
    }
    if (subcategoryId) {
      params.push(subcategoryId);
      where.push(`i.subcategory_id = $${params.length}`);
    }
    if (genderId) {
      params.push(genderId);
      where.push(`i.gender_id = $${params.length}`);
    }
    if (colorId) {
      params.push(colorId);
      where.push(`i.color_id = $${params.length}`);
    }
    if (sizeId) {
      params.push(sizeId);
      where.push(`i.size_id = $${params.length}`);
    }
    if (status === "active") {
      where.push(`i.is_active = TRUE`);
    } else if (status === "inactive") {
      where.push(`i.is_active = FALSE`);
    }
    if (approval !== "all" && ["PENDING", "APPROVED", "REJECTED"].includes(approval)) {
      params.push(approval);
      where.push(`i.approval_status = $${params.length}`);
    }
    if (cursorSku && cursorId) {
      params.push(cursorSku, cursorId);
      where.push(`(i.sku, i.id) > ($${params.length - 1}, $${params.length}::uuid)`);
    }

    params.push(limit + 1);
    const limitParam = `$${params.length}`;
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const started = performance.now();
    const res = await query(
      `SELECT
         i.id, i.sku, i.legacy_code, i.name, i.description, i.sku_year,
         i.hsn_code, i.gst_rate, i.unit_of_measure, i.approval_status,
         i.is_active, i.version, i.created_at, i.updated_at,
         c.id AS category_id, c.code AS category_code, c.name AS category_name,
         sc.id AS subcategory_id, sc.name AS subcategory_name,
         g.id AS gender_id, g.code AS gender_code, g.name AS gender_name,
         cl.id AS color_id, cl.code AS color_code, cl.name AS color_name,
         sz.id AS size_id, sz.code AS size_code, sz.name AS size_name,
         p.id AS photo_id
       FROM items i
       JOIN sku_categories c ON c.id = i.category_id
       LEFT JOIN sku_subcategories sc ON sc.id = i.subcategory_id
       LEFT JOIN sku_genders g ON g.id = i.gender_id
       LEFT JOIN sku_colors cl ON cl.id = i.color_id
       LEFT JOIN sku_sizes sz ON sz.id = i.size_id
       LEFT JOIN LATERAL (
         SELECT id FROM item_photos ip
         WHERE ip.item_id = i.id AND ip.is_primary = TRUE
         ORDER BY ip.created_at DESC LIMIT 1
       ) p ON TRUE
       ${whereClause}
       ORDER BY i.sku ASC, i.id ASC
       LIMIT ${limitParam}`,
      params
    );
    const queryMs = Math.round(performance.now() - started);

    const hasMore = res.rows.length > limit;
    const rows = hasMore ? res.rows.slice(0, limit) : res.rows;
    const last = rows[rows.length - 1];

    return ok(rows, {
      limit,
      hasMore,
      queryMs,
      nextCursor: hasMore && last ? { sku: last.sku, id: last.id } : null,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "items.write");
    const body = itemCreateSchema.parse(await req.json());

    // Similar-product check using pg_trgm similarity BEFORE creating
    if (!body.ignoreSimilarWarning) {
      const similar = await query(
        `SELECT id, sku, name, similarity(name, $1) AS score
         FROM items
         WHERE similarity(name, $1) >= 0.45
            OR LOWER(name) = LOWER($1)
         ORDER BY score DESC
         LIMIT 5`,
        [body.name]
      );
      if ((similar.rowCount ?? 0) > 0) {
        return fail(
          409,
          "SIMILAR_ITEMS_FOUND",
          "Similar products already exist. Review them or confirm to create anyway.",
          { similarItems: similar.rows }
        );
      }
    }

    const created = await withTransaction(async (client) => {
      // Auto-find or auto-create attributes from typed names (no separate SKU Engine setup required!)
      const cat = await findOrCreateAttr(client, "sku_categories", 3, body.categoryName, body.categoryId);
      if (!cat) {
        throw Object.assign(new Error("Category / Patch is required."), { code: "23503" });
      }
      const subId = await findOrCreateSubcategory(client, cat.id, body.subcategoryName, body.subcategoryId);
      const gen = await findOrCreateAttr(client, "sku_genders", 2, body.genderName, body.genderId);
      const col = await findOrCreateAttr(client, "sku_colors", 2, body.colorName, body.colorId);
      const sz = await findOrCreateAttr(client, "sku_sizes", 2, body.sizeName, body.sizeId);

      let finalSku = body.sku?.trim().toUpperCase() || "";
      if (!finalSku) {
        const config = await getActiveSkuConfig(client);
        const allocated = await allocateNextSku(client, config, {
          year: body.skuYear,
          category: cat.code,
          gender: gen?.code ?? null,
          color: col?.code ?? null,
          size: sz?.code ?? null,
        });
        finalSku = allocated.sku;
      }

      const insertRes = await client.query(
        `INSERT INTO items (
           sku, legacy_code, name, description, sku_year,
           category_id, subcategory_id, gender_id, color_id, size_id,
           hsn_code, gst_rate, unit_of_measure, is_active, created_by, updated_by
         ) VALUES (
           $1, $2, $3, $4, $5,
           $6, $7, $8, $9, $10,
           $11, $12, $13, $14, $15, $15
         )
         RETURNING *`,
        [
          finalSku,
          body.legacyCode ?? null,
          body.name,
          body.description ?? null,
          body.skuYear,
          cat.id,
          subId,
          gen?.id ?? null,
          col?.id ?? null,
          sz?.id ?? null,
          body.hsnCode ?? null,
          body.gstRate,
          body.unitOfMeasure,
          body.isActive,
          user.id,
        ]
      );

      const item = insertRes.rows[0];
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "ITEM",
          entityId: item.id,
          newValues: item,
          ipAddress: getClientIp(req),
        },
        client
      );
      return item;
    });

    return ok(created, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
