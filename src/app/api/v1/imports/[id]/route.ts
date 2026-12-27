import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError, ok } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "imports.run");
    const { id } = await ctx.params;

    const res = await query(
      `SELECT b.*, u.full_name AS uploaded_by_name
       FROM import_batches b
       LEFT JOIN users u ON u.id = b.uploaded_by
       WHERE b.id = $1`,
      [id]
    );
    if (res.rowCount === 0) return fail(404, "NOT_FOUND", "Import batch not found.");

    const errorsRes = await query(
      `SELECT row_number, sku_value, field_name, error_type, error_message
       FROM import_row_errors
       WHERE batch_id = $1
       ORDER BY row_number ASC
       LIMIT 50`,
      [id]
    );

    return ok({ batch: res.rows[0], sampleErrors: errorsRes.rows });
  } catch (err) {
    return handleApiError(err);
  }
}
