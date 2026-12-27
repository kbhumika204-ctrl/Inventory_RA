import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, hashPassword, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { z } from "zod";

const createUserSchema = z.object({
  email: z.string().trim().email("Valid email required."),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(10, "Password must be at least 10 characters."),
  roleCode: z.string().trim().min(2).max(40),
});

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "users.manage");
    const res = await query(`
      SELECT u.id, u.email, u.full_name, u.is_active, u.last_login_at, u.created_at,
             COALESCE(array_agg(r.code) FILTER (WHERE r.code IS NOT NULL), '{}') AS roles
      FROM users u
      LEFT JOIN user_roles ur ON ur.user_id = u.id
      LEFT JOIN roles r ON r.id = ur.role_id
      GROUP BY u.id
      ORDER BY u.full_name ASC
    `);
    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const admin = await requirePermission(req, "users.manage");
    const body = createUserSchema.parse(await req.json());
    const email = body.email.toLowerCase();

    const created = await withTransaction(async (client) => {
      const roleRes = await client.query<{ id: string }>(
        `SELECT id FROM roles WHERE code = $1 LIMIT 1`,
        [body.roleCode]
      );
      if (roleRes.rowCount === 0) return { error: "ROLE_NOT_FOUND" as const };

      const uRes = await client.query(
        `INSERT INTO users (email, full_name, password_hash, is_active)
         VALUES ($1, $2, $3, TRUE)
         RETURNING id, email, full_name, is_active, created_at`,
        [email, body.fullName, hashPassword(body.password)]
      );
      const user = uRes.rows[0];

      await client.query(
        `INSERT INTO user_roles (user_id, role_id) VALUES ($1, $2)`,
        [user.id, roleRes.rows[0].id]
      );

      await writeAuditLog(
        {
          userId: admin.id,
          userEmail: admin.email,
          action: "CREATE",
          entityType: "USER",
          entityId: user.id,
          newValues: { email, fullName: body.fullName, roleCode: body.roleCode },
          ipAddress: getClientIp(req),
        },
        client
      );
      return { user };
    });

    if ("error" in created) {
      return fail(400, "ROLE_NOT_FOUND", `Role '${body.roleCode}' does not exist.`);
    }
    return ok(created.user, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
