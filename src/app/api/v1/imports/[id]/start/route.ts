import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { importColumnMappingSchema } from "@/lib/validators";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(req: NextRequest, ctx: RouteContext) {
  try {
    const user = await requirePermission(req, "imports.run");
    const { id } = await ctx.params;
    const body = importColumnMappingSchema.parse(await req.json());

    const res = await query(
      `UPDATE import_batches
       SET column_mapping = $1::jsonb,
           auto_create_attributes = $2,
           status = 'QUEUED',
           error_summary = NULL
       WHERE id = $3 AND status IN ('UPLOADED', 'FAILED')
       RETURNING *`,
      [JSON.stringify(body.columnMapping), body.autoCreateAttributes, id]
    );

    if (res.rowCount === 0) {
      return fail(409, "INVALID_BATCH_STATE", "Batch not found or already queued/processing/completed.");
    }

    await writeAuditLog({
      userId: user.id,
      userEmail: user.email,
      action: "IMPORT_QUEUED",
      entityType: "IMPORT_BATCH",
      entityId: id,
      newValues: { columnMapping: body.columnMapping, autoCreateAttributes: body.autoCreateAttributes },
      ipAddress: getClientIp(req),
    });

    return ok(res.rows[0]);
  } catch (err) {
    return handleApiError(err);
  }
}
