import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { skuConfigUpdateSchema } from "@/lib/validators";
import { previewSku, type SkuConfigRecord } from "@/lib/sku-engine";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "items.read");
    const res = await query<SkuConfigRecord>(
      `SELECT id, name, description, segments, separator, series_style, series_scope,
              series_length, is_confirmed, is_active, version
       FROM sku_configs
       WHERE is_active = TRUE
       LIMIT 1`
    );

    const config = res.rows[0] ?? null;
    let sample = null;
    if (config) {
      sample = previewSku(
        config,
        {
          year: String(new Date().getFullYear()),
          category: "CAT",
          gender: "GN",
          color: "CL",
          size: "SZ",
        },
        1
      );
    }

    const counters = await query(
      `SELECT scope_key, last_value, updated_at FROM sku_counters ORDER BY updated_at DESC LIMIT 20`
    );

    return ok({ config, sample, counters: counters.rows });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: NextRequest) {
  try {
    const user = await requirePermission(req, "sku.config");
    const body = skuConfigUpdateSchema.parse(await req.json());

    const updated = await withTransaction(async (client) => {
      const prevRes = await client.query<SkuConfigRecord>(
        `SELECT * FROM sku_configs WHERE is_active = TRUE LIMIT 1 FOR UPDATE`
      );
      const prev = prevRes.rows[0] ?? null;

      let row;
      if (prev) {
        const res = await client.query(
          `UPDATE sku_configs
           SET name = $1,
               description = $2,
               segments = $3::jsonb,
               separator = $4,
               series_style = $5,
               series_scope = $6,
               series_length = $7,
               is_confirmed = $8,
               version = version + 1,
               updated_by = $9,
               updated_at = now()
           WHERE id = $10
           RETURNING *`,
          [
            body.name,
            body.description ?? null,
            JSON.stringify(body.segments),
            body.separator,
            body.seriesStyle,
            body.seriesScope,
            body.seriesLength,
            body.isConfirmed,
            user.id,
            prev.id,
          ]
        );
        row = res.rows[0];
      } else {
        const res = await client.query(
          `INSERT INTO sku_configs (name, description, segments, separator, series_style, series_scope, series_length, is_confirmed, is_active, updated_by)
           VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7, $8, TRUE, $9)
           RETURNING *`,
          [
            body.name,
            body.description ?? null,
            JSON.stringify(body.segments),
            body.separator,
            body.seriesStyle,
            body.seriesScope,
            body.seriesLength,
            body.isConfirmed,
            user.id,
          ]
        );
        row = res.rows[0];
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CONFIG_UPDATE",
          entityType: "SKU_CONFIG",
          entityId: row.id,
          oldValues: prev,
          newValues: row,
          ipAddress: getClientIp(req),
        },
        client
      );

      return row;
    });

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}
