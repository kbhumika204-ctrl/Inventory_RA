import type { NextRequest } from "next/server";
import {
  deleteSessionByToken,
  getClientIp,
  getRequestUser,
  SESSION_COOKIE_NAME,
} from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";

export async function POST(req: NextRequest) {
  try {
    const user = await getRequestUser(req);
    const token = req.cookies.get(SESSION_COOKIE_NAME)?.value;
    if (token) {
      await deleteSessionByToken(token);
    }
    if (user) {
      await writeAuditLog({
        userId: user.id,
        userEmail: user.email,
        action: "LOGOUT",
        entityType: "SESSION",
        entityId: user.id,
        ipAddress: getClientIp(req),
      });
    }

    const res = ok({ signedOut: true });
    res.cookies.delete(SESSION_COOKIE_NAME);
    return res;
  } catch (err) {
    return handleApiError(err);
  }
}
