import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { purchaseOrderCreateSchema } from "@/lib/validators";
import { calculatePurchaseDocument } from "@/lib/calculations";
import { nextDocumentNumber } from "@/lib/inventory";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "purchase.read");
    const status = req.nextUrl.searchParams.get("status") || "all";
    const q = (req.nextUrl.searchParams.get("q") ?? "").trim();

    const where: string[] = [];
    const params: unknown[] = [];

    if (status !== "all") {
      params.push(status);
      where.push(`po.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(po.po_number ILIKE ${p} OR v.name ILIKE ${p})`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const res = await query(
      `SELECT
         po.id, po.po_number, po.po_date, po.currency_code, po.exchange_rate,
         po.subtotal, po.discount_amount, po.other_charges, po.gst_total,
         po.grand_total, po.grand_total_inr, po.status, po.remarks, po.created_at,
         v.id AS vendor_id, v.code AS vendor_code, v.name AS vendor_name,
         (SELECT COUNT(*)::int FROM purchase_order_lines l WHERE l.purchase_order_id = po.id) AS line_count
       FROM purchase_orders po
       JOIN vendors v ON v.id = po.vendor_id
       ${whereClause}
       ORDER BY po.po_date DESC, po.created_at DESC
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
    const user = await requirePermission(req, "purchase.write");
    const body = purchaseOrderCreateSchema.parse(await req.json());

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
        if (!itemMap.has(l.itemId)) {
          throw new Error(`Product ID ${l.itemId} not found.`);
        }
      }

      const calc = calculatePurchaseDocument(
        body.lines.map((l) => {
          const item = itemMap.get(l.itemId)!;
          return {
            qty: l.qty,
            unitRate: l.unitRate,
            discountAmount: l.discountAmount,
            gstRate: l.gstRate !== undefined ? l.gstRate : Number(item.gst_rate),
          };
        }),
        body.charges,
        body.exchangeRate,
        body.docDiscount
      );

      const poNumber = await nextDocumentNumber(client, "PO", body.poDate);

      const poRes = await client.query(
        `INSERT INTO purchase_orders (
           po_number, po_date, vendor_id, currency_code, exchange_rate,
           subtotal, discount_amount, other_charges, gst_total,
           grand_total, grand_total_inr, status, remarks, created_by, updated_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'OPEN',$12,$13,$13)
         RETURNING *`,
        [
          poNumber,
          body.poDate,
          body.vendorId,
          body.currencyCode,
          body.exchangeRate,
          calc.subtotal,
          calc.discountAmount,
          calc.otherCharges,
          calc.gstTotal,
          calc.grandTotal,
          calc.grandTotalInr,
          body.remarks ?? null,
          user.id,
        ]
      );
      const po = poRes.rows[0];

      for (let i = 0; i < body.lines.length; i++) {
        const l = body.lines[i];
        const c = calc.lines[i];
        const item = itemMap.get(l.itemId)!;
        await client.query(
          `INSERT INTO purchase_order_lines (
             purchase_order_id, line_no, item_id, sku_snapshot, name_snapshot,
             hsn_snapshot, gst_rate, qty, unit_rate, discount_amount,
             taxable_value, gst_amount, line_total
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
          [
            po.id,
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
            c.gstAmount,
            c.lineTotal,
          ]
        );
      }

      for (const ch of calc.charges) {
        await client.query(
          `INSERT INTO purchase_order_charges (purchase_order_id, charge_name, amount, gst_rate, gst_amount)
           VALUES ($1,$2,$3,$4,$5)`,
          [po.id, ch.chargeName, ch.amount, ch.gstRate, ch.gstAmount]
        );
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "PURCHASE_ORDER",
          entityId: po.id,
          newValues: { poNumber, vendorId: body.vendorId, grandTotal: calc.grandTotal, lineCount: body.lines.length },
          ipAddress: getClientIp(req),
        },
        client
      );

      // IMPORTANT: Purchase Order NEVER modifies stock_ledger or stock_balances
      return po;
    });

    if (!created) return fail(500, "CREATE_FAILED", "Could not create purchase order.");
    return ok(created, undefined, 201);
  } catch (err) {
    return handleApiError(err);
  }
}
