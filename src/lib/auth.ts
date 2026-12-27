import crypto from "node:crypto";
import { cookies } from "next/headers";
import type { NextRequest } from "next/server";
import { query } from "@/lib/db";

export const SESSION_COOKIE_NAME = "inv_session";

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
}

export class AuthError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(":");
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const storedBuf = Buffer.from(keyHex, "hex");
  if (derived.length !== storedBuf.length) return false;
  return crypto.timingSafeEqual(derived, storedBuf);
}

export function hashSessionToken(token: string): string {
  return crypto.createHash("sha256").update(token).digest("hex");
}

export async function createSession(
  userId: string,
  ipAddress?: string | null,
  userAgent?: string | null
): Promise<{ token: string; expiresAt: Date }> {
  const ttlHours = Number(process.env.SESSION_TTL_HOURS ?? 12);
  const token = crypto.randomBytes(32).toString("hex");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + ttlHours * 60 * 60 * 1000);

  await query(
    `INSERT INTO sessions (user_id, token_hash, ip_address, user_agent, expires_at)
     VALUES ($1, $2, $3, $4, $5)`,
    [userId, tokenHash, ipAddress ?? null, userAgent ?? null, expiresAt.toISOString()]
  );

  await query("UPDATE users SET last_login_at = now() WHERE id = $1", [userId]);

  return { token, expiresAt };
}

export async function deleteSessionByToken(token: string): Promise<void> {
  const tokenHash = hashSessionToken(token);
  await query("DELETE FROM sessions WHERE token_hash = $1", [tokenHash]);
}

async function fetchUserBySessionToken(token: string | undefined): Promise<AuthUser | null> {
  if (!token) return null;
  const tokenHash = hashSessionToken(token);

  const sessionRes = await query<{
    id: string;
    email: string;
    full_name: string;
    is_active: boolean;
  }>(
    `SELECT u.id, u.email, u.full_name, u.is_active
     FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = $1
       AND s.expires_at > now()
     LIMIT 1`,
    [tokenHash]
  );

  if (sessionRes.rowCount === 0 || !sessionRes.rows[0].is_active) {
    return null;
  }

  const user = sessionRes.rows[0];

  const rbacRes = await query<{ role_code: string; perm_code: string | null }>(
    `SELECT r.code AS role_code, p.code AS perm_code
     FROM user_roles ur
     JOIN roles r ON r.id = ur.role_id
     LEFT JOIN role_permissions rp ON rp.role_id = r.id
     LEFT JOIN permissions p ON p.id = rp.permission_id
     WHERE ur.user_id = $1`,
    [user.id]
  );

  const roles = new Set<string>();
  const permissions = new Set<string>();
  for (const row of rbacRes.rows) {
    roles.add(row.role_code);
    if (row.perm_code) permissions.add(row.perm_code);
  }

  return {
    id: user.id,
    email: user.email,
    fullName: user.full_name,
    roles: [...roles],
    permissions: [...permissions],
  };
}

export async function getRequestUser(req: NextRequest): Promise<AuthUser | null> {
  const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
  return fetchUserBySessionToken(token);
}

export async function getServerSessionUser(): Promise<AuthUser | null> {
  try {
    const store = await cookies();
    const token = store.get(SESSION_COOKIE_NAME)?.value;
    return await fetchUserBySessionToken(token);
  } catch {
    return null;
  }
}

export async function requirePermission(
  req: NextRequest,
  permission: string
): Promise<AuthUser> {
  const user = await getRequestUser(req);
  if (!user) {
    throw new AuthError(401, "UNAUTHORIZED", "Authentication required. Please sign in.");
  }
  if (!user.permissions.includes(permission) && !user.roles.includes("ADMIN")) {
    throw new AuthError(
      403,
      "FORBIDDEN",
      `Missing required permission: ${permission}`
    );
  }
  return user;
}

export function getClientIp(req: NextRequest): string | null {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return req.headers.get("x-real-ip");
}
