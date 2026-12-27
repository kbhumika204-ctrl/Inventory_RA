import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "inventory.read");
    const itemId = req.nextUrl.searchParams.get("itemId") || null;
    const movementType = req.nextUrl.searchParams.get("movementType") || "all";
    const sourceDocNo = (req.nextUrl.searchParams.get("docNo") ?? "").trim();
    const limit = Math.min(Math.max(Number(req.nextUrl.searchParams.get("limit") ?? 100), 1), 250);

    const where: string[] = [];
    const params: unknown[] = [];

    if (itemId) {
      params.push(itemId);
      where.push(`sl.item_id = $${params.length}`);
    }
    if (movementType !== "all") {
      params.push(movementType);
      where.push(`sl.movement_type = $${params.length}`);
    }
    if (sourceDocNo) {
      params.push(`%${sourceDocNo}%`);
      where.push(`sl.source_doc_no ILIKE $${params.length}`);
    }

    params.push(limit);
    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const res = await query(
      `SELECT
         sl.id, sl.item_id, i.sku, i.name AS item_name,
         sl.movement_type, sl.qty_delta, sl.unit_cost_inr,
         sl.source_doc_type, sl.source_doc_id, sl.source_doc_no,
         sl.remarks, sl.movement_date, u.full_name AS created_by_name
       FROM stock_ledger sl
       JOIN items i ON i.id = sl.item_id
       LEFT JOIN users u ON u.id = sl.created_by
       ${whereClause}
       ORDER BY sl.movement_date DESC, sl.id DESC
       LIMIT $${params.length}`,
      params
    );

    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}
