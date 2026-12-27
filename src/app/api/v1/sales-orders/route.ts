import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { salesOrderCreateSchema } from "@/lib/validators";
import { calculateSalesDocument } from "@/lib/calculations";
import { nextDocumentNumber } from "@/lib/inventory";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "sales.read");
    const status = req.nextUrl.searchParams.get("status") || "all";

    const where = status !== "all" ? `WHERE so.status = $1` : "";
    const params = status !== "all" ? [status] : [];

    const res = await query(
      `SELECT
         so.id, so.so_number, so.so_date, so.place_of_supply, so.is_interstate,
         so.subtotal, so.discount_amount, so.taxable_total,
         so.cgst_total, so.sgst_total, so.igst_total, so.grand_total,
         so.status, so.created_at,
         c.id AS customer_id, c.code AS customer_code, c.name AS customer_name,
         (SELECT COUNT(*)::int FROM sales_order_lines l WHERE l.sales_order_id = so.id) AS line_count
       FROM sales_orders so
       JOIN customers c ON c.id = so.customer_id
       ${where}
       ORDER BY so.so_date DESC, so.created_at DESC
       LIMIT 100`,
      params
    );

    return ok(res.rows);
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: NextRequest) {
  try {
    const user = await requirePermission(req, "sales.write");
    const body = salesOrderCreateSchema.parse(await req.json());

    const created = await withTransaction(async (client) => {
      const itemIds = [...new Set(body.lines.map((l) => l.itemId))];
      const itemRes = await client.query<{
        id: string;
        sku: string;
        name: string;
        hsn_code: string | null;
        gst_rate: string;
      }>(
        `SELECT id, sku, name, hsn_code, gst_rate FROM items WHERE id = ANY($1::uuid[])`,
        [itemIds]
      );
      const itemMap = new Map(itemRes.rows.map((r) => [r.id, r]));

      for (const l of body.lines) {
        if (!itemMap.has(l.itemId)) throw new Error(`Product ID ${l.itemId} not found.`);
      }

      // Automatically retrieve HSN & GST rate from item master
      const calc = calculateSalesDocument(
        body.lines.map((l) => ({
          qty: l.qty,
          unitRate: l.unitRate,
          discountAmount: l.discountAmount,
          gstRate: Number(itemMap.get(l.itemId)!.gst_rate),
        })),
        body.isInterstate,
        body.docDiscount
      );

      const soNumber = await nextDocumentNumber(client, "SO", body.soDate);

      const soRes = await client.query(
        `INSERT INTO sales_orders (
           so_number, so_date, customer_id, place_of_supply, is_interstate,
           subtotal, discount_amount, taxable_total,
           cgst_total, sgst_total, igst_total, grand_total,
           status, remarks, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'OPEN',$13,$14,$14)
         RETURNING *`,
        [
          soNumber,
          body.soDate,
          body.customerId,
          body.placeOfSupply ?? null,
          body.isInterstate,
          calc.subtotal,
          calc.discountAmount,
          calc.taxableTotal,
          calc.cgstTotal,
          calc.sgstTotal,
          calc.igstTotal,
          calc.grandTotal,
          body.remarks ?? null,
          user.id,
        ]
      );
      const so = soRes.rows[0];

      for (let i = 0; i < body.lines.length; i++) {
        const l = body.lines[i];
        const c = calc.lines[i];
        const item = itemMap.get(l.itemId)!;
        await client.query(
          `INSERT INTO sales_order_lines (
             sales_order_id, line_no, item_id, sku_snapshot, name_snapshot,
             hsn_snapshot, gst_rate, qty, unit_rate, discount_amount,
             taxable_value, cgst_amount, sgst_amount, igst_amount, line_total
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [
            so.id,
            i + 1,
            item.id,
            item.sku,
            item.name,
            item.hsn_code,
            c.gstRate,
            c.qty,
            c.unitRate,
            c.discountAmount,
            c.taxableValue,
            c.cgstAmount,
            c.sgstAmount,
            c.igstAmount,
            c.lineTotal,
          ]
        );
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "SALES_ORDER",
          entityId: so.id,
          newValues: { soNumber, customerId: body.customerId, grandTotal: calc.grandTotal },
          ipAddress: getClientIp(req),
        },
        client
      );

      // IMPORTANT: Sales Order NEVER reduces stock
      return so;
    });

    return ok(created, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
