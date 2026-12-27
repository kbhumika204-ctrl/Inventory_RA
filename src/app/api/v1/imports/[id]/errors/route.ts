import { NextResponse, type NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

function escapeCsv(val: unknown): string {
  const s = val === null || val === undefined ? "" : String(val);
  if (/[",\n\r]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "imports.run");
    const { id } = await ctx.params;

    const batchRes = await query<{ file_name: string }>(
      `SELECT file_name FROM import_batches WHERE id = $1`,
      [id]
    );
    if (batchRes.rowCount === 0) return fail(404, "NOT_FOUND", "Import batch not found.");

    const errRes = await query(
      `SELECT row_number, sku_value, field_name, error_type, error_message
       FROM import_row_errors
       WHERE batch_id = $1
       ORDER BY row_number ASC`,
      [id]
    );

    const lines = [
      ["Row Number", "SKU", "Field", "Error Type", "Message"].join(","),
      ...errRes.rows.map((r) =>
        [r.row_number, r.sku_value, r.field_name, r.error_type, r.error_message]
          .map(escapeCsv)
          .join(",")
      ),
    ];

    const safeName = batchRes.rows[0].file_name.replace(/\.xlsx$/i, "").replace(/[^a-zA-Z0-9_-]/g, "_");
    return new NextResponse(lines.join("\r\n"), {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="${safeName}-errors.csv"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
