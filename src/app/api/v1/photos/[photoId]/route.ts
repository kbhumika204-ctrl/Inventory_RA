import fs from "node:fs/promises";
import path from "node:path";
import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError } from "@/lib/api-response";

type RouteContext = { params: Promise<{ photoId: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "items.read");
    const { photoId } = await ctx.params;

    const res = await query<{ file_path: string; mime_type: string }>(
      `SELECT file_path, mime_type FROM item_photos WHERE id = $1`,
      [photoId]
    );
    if (res.rowCount === 0) return fail(404, "NOT_FOUND", "Photo not found.");

    const photoDir = path.resolve(process.cwd(), process.env.PHOTO_STORAGE_DIR || "./images");
    const safeFile = path.basename(res.rows[0].file_path);
    const absPath = path.join(photoDir, safeFile);

    const data = await fs.readFile(absPath);
    return new NextResponse(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": res.rows[0].mime_type,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
