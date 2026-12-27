import type { NextRequest } from "next/server";
import { z } from "zod";
import { withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";

const patchUserSchema = z.object({
  isActive: z.boolean().optional(),
  roleCode: z.string().trim().min(2).max(40).optional(),
});

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, ctx: RouteContext) {
  try {
    const admin = await requirePermission(req, "users.manage");
    const { id } = await ctx.params;
    const body = patchUserSchema.parse(await req.json());

    const result = await withTransaction(async (client) => {
      const prevRes = await client.query(`SELECT id, email, is_active FROM users WHERE id = $1 FOR UPDATE`, [id]);
      if (prevRes.rowCount === 0) return { error: "NOT_FOUND" as const };
      const prev = prevRes.rows[0];

      if (body.isActive !== undefined) {
        await client.query(`UPDATE users SET is_active = $1, updated_at = now() WHERE id = $2`, [body.isActive, id]);
        // Deactivating a user immediately revokes all active sessions
        if (!body.isActive) {
          await client.query(`DELETE FROM sessions WHERE user_id = $1`, [id]);
        }
      }

      if (body.roleCode) {
        const roleRes = await client.query<{ id: string }>(`SELECT id FROM roles WHERE code = $1`, [body.roleCode]);
        if (roleRes.rowCount === 0) return { error: "ROLE_NOT_FOUND" as const };
        await client.query(`DELETE FROM user_roles WHERE user_id = $1`, [id]);
        await client.query(`INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`, [id, roleRes.rows[0].id]);
      }

      await writeAuditLog(
        {
          userId: admin.id,
          userEmail: admin.email,
          action: body.isActive === false ? "DEACTIVATE" : "UPDATE",
          entityType: "USER",
          entityId: id,
          oldValues: { is_active: prev.is_active },
          newValues: body,
          ipAddress: getClientIp(req),
        },
        client
      );
      return { ok: true };
    });

    if ("error" in result) {
      if (result.error === "NOT_FOUND") return fail(404, "NOT_FOUND", "User not found.");
      return fail(400, "ROLE_NOT_FOUND", "Role does not exist.");
    }
    return ok({ updated: true });
  } catch (err) {
    return handleApiError(err);
  }
}
