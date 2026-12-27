import type { NextRequest } from "next/server";
import { getRequestUser } from "@/lib/auth";
import { ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  const user = await getRequestUser(req);
  if (!user) {
    return ok({ authenticated: false, user: null });
  }
  return ok({ authenticated: true, user });
}
