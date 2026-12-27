import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import ExcelJS from "exceljs";
import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "imports.run");
    const res = await query(
      `SELECT b.*, u.full_name AS uploaded_by_name
       FROM import_batches b
       LEFT JOIN users u ON u.id = b.uploaded_by
       ORDER BY b.created_at DESC
       LIMIT 50`
    );
    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "imports.run");
    const formData = await req.formData();
    const file = formData.get("file");

    if (!(file instanceof File)) {
      return fail(400, "FILE_REQUIRED", "Upload an .xlsx Excel file.");
    }
    if (!file.name.toLowerCase().endsWith(".xlsx")) {
      return fail(400, "INVALID_FILE_TYPE", "Only .xlsx Excel files are supported for streaming import.");
    }

    const uploadDir = path.resolve(
      process.cwd(),
      process.env.IMPORT_UPLOAD_DIR || "./storage/imports"
    );
    await fs.mkdir(uploadDir, { recursive: true });

    const storedName = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}.xlsx`;
    const absPath = path.join(uploadDir, storedName);
    const buffer = Buffer.from(await file.arrayBuffer());
    await fs.writeFile(absPath, buffer);

    // Stream only the first row to detect column headers without loading 100k rows into RAM
    const headers: string[] = [];
    const reader = new ExcelJS.stream.xlsx.WorkbookReader(absPath, {
      entries: "emit",
      sharedStrings: "cache",
      worksheets: "emit",
    });

    for await (const worksheetReader of reader) {
      for await (const row of worksheetReader) {
        const vals = Array.isArray(row.values) ? row.values : [];
        for (let i = 1; i < vals.length; i++) {
          const cellVal = vals[i];
          const text = cellVal !== null && cellVal !== undefined ? String(cellVal).trim() : "";
          headers.push(text || `Column_${i}`);
        }
        break; // First row only
      }
      break; // First sheet only
    }

    if (headers.length === 0) {
      await fs.unlink(absPath).catch(() => {});
      return fail(400, "EMPTY_FILE", "No header row was detected in the uploaded workbook.");
    }

    const res = await query(
      `INSERT INTO import_batches (file_name, stored_path, detected_headers, status, uploaded_by)
       VALUES ($1, $2, $3::jsonb, 'UPLOADED', $4)
       RETURNING *`,
      [file.name, storedName, JSON.stringify(headers), user.id]
    );

    const batch = res.rows[0];
    await writeAuditLog({
      userId: user.id,
      userEmail: user.email,
      action: "IMPORT_UPLOAD",
      entityType: "IMPORT_BATCH",
      entityId: batch.id,
      newValues: { fileName: file.name, headers },
      ipAddress: getClientIp(req),
    });

    return ok(batch, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
