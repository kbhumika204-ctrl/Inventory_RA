import { NextResponse } from "next/server";
import { checkDatabaseHealth } from "@/lib/db";

export async function GET() {
  const db = await checkDatabaseHealth();
  return NextResponse.json(
    {
      status: db.ok ? "ok" : "degraded",
      database: db,
      timestamp: new Date().toISOString(),
    },
    { status: db.ok ? 200 : 503 }
  );
}
