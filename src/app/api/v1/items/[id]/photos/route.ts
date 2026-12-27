import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

const ALLOWED_MIME = new Map([
  ["image/jpeg", ".jpg"],
  ["image/png", ".png"],
  ["image/webp", ".webp"],
]);
const MAX_BYTES = 5 * 1024 * 1024; // 5 MB

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "items.write");
    const { id } = await ctx.params;

    const itemRes = await query<{ id: string; sku: string }>(
      `SELECT id, sku FROM items WHERE id = $1`,
      [id]
    );
    if (itemRes.rowCount === 0) return fail(404, "NOT_FOUND", "Item not found.");
    const sku = itemRes.rows[0].sku;

    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return fail(400, "FILE_REQUIRED", "Attach an image file under field name 'file'.");
    }

    const ext = ALLOWED_MIME.get(file.type);
    if (!ext) {
      return fail(400, "INVALID_FILE_TYPE", "Only JPG, PNG, and WebP images are allowed.");
    }
    if (file.size > MAX_BYTES) {
      return fail(400, "FILE_TOO_LARGE", "Image size must be 5 MB or less.");
    }

    const safeSku = sku.replace(/[^A-Z0-9_-]/gi, "_");
    const photoDir = path.resolve(process.cwd(), process.env.PHOTO_STORAGE_DIR || "./images");
    await fs.mkdir(photoDir, { recursive: true });

    // Save photo directly named by SKU inside the images folder (e.g. images/2026100110101A0001.jpg)
    const relName = `${safeSku}${ext}`;
    const absPath = path.join(photoDir, relName);
    const buf = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(absPath, buf);

    const record = await withTransaction(async (client) => {
      await client.query(`UPDATE item_photos SET is_primary = FALSE WHERE item_id = $1`, [id]);
      const inserted = await client.query(
        `INSERT INTO item_photos (item_id, file_path, original_name, mime_type, file_size_bytes, is_primary, uploaded_by)
         VALUES ($1, $2, $3, $4, $5, TRUE, $6)
         RETURNING id, original_name, mime_type, file_size_bytes, is_primary, created_at`,
        [id, relName, file.name, file.type, file.size, user.id]
      );
      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "PHOTO_UPLOAD",
          entityType: "ITEM",
          entityId: id,
          newValues: { fileName: relName, sku },
          ipAddress: getClientIp(req),
        },
        client
      );
      return inserted.rows[0];
    });

    return ok(record, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
