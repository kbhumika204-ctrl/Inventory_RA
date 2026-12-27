import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import {
  createSession,
  getClientIp,
  SESSION_COOKIE_NAME,
  verifyPassword,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { loginSchema } from "@/lib/validators";

export async function POST(req: NextRequest) {
  try {
    const body = loginSchema.parse(await req.json());
    const email = body.email.toLowerCase();

    const userRes = await query<{
      id: string;
      email: string;
      full_name: string;
      password_hash: string;
      is_active: boolean;
    }>(
      `SELECT id, email, full_name, password_hash, is_active
       FROM users WHERE email = $1 LIMIT 1`,
      [email]
    );

    if (userRes.rowCount === 0 || !userRes.rows[0].is_active) {
      return fail(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const user = userRes.rows[0];
    if (!verifyPassword(body.password, user.password_hash)) {
      return fail(401, "INVALID_CREDENTIALS", "Invalid email or password.");
    }

    const ip = getClientIp(req);
    const { token, expiresAt } = await createSession(
      user.id,
      ip,
      req.headers.get("user-agent")
    );

    await writeAuditLog({
      userId: user.id,
      userEmail: user.email,
      action: "LOGIN",
      entityType: "SESSION",
      entityId: user.id,
      ipAddress: ip,
    });

    const response = ok({
      user: {
        id: user.id,
        email: user.email,
        fullName: user.full_name,
      },
    });

    response.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.COOKIE_SECURE === "true",
      expires: expiresAt,
      path: "/",
    });

    return response;
  } catch (err) {
    return handleApiError(err);
  }
}
