import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "audit.read");
    const entityType = req.nextUrl.searchParams.get("entityType") || null;
    const action = req.nextUrl.searchParams.get("action") || null;
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? 100), 1), 250);

    const where: string[] = [];
    const params: unknown[] = [];

    if (entityType) {
      params.push(entityType);
      where.push(`entity_type = $${params.length}`);
    }
    if (action) {
      params.push(action);
      where.push(`action = $${params.length}`);
    }

    params.push(limit);
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const res = await query(
      `SELECT id, occurred_at, user_id, user_email, action, entity_type, entity_id,
              old_values, new_values, ip_address
       FROM audit_log
       ${whereClause}
       ORDER BY occurred_at DESC, id DESC
       LIMIT $${params.length}`,
      params
    );

    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}
