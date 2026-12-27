import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { salesInvoiceCreateSchema } from "@/lib/validators";
import { calculateSalesDocument } from "@/lib/calculations";
import { nextDocumentNumber } from "@/lib/inventory";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "sales.read");
    const status = req.nextUrl.searchParams.get("status") || "all";

    const where = status !== "all" ? `WHERE si.status = $1` : "";
    const params = status !== "all" ? [status] : [];

    const res = await query(
      `SELECT
         si.id, si.invoice_number, si.invoice_date, si.place_of_supply, si.is_interstate,
         si.subtotal, si.discount_amount, si.taxable_total,
         si.cgst_total, si.sgst_total, si.igst_total, si.gst_total,
         si.round_off, si.grand_total, si.status, si.posted_at, si.created_at,
         c.id AS customer_id, c.code AS customer_code, c.name AS customer_name, c.gstin AS customer_gstin,
         so.so_number,
         (SELECT COUNT(*)::int FROM sales_invoice_lines l WHERE l.sales_invoice_id = si.id) AS line_count
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       LEFT JOIN sales_orders so ON so.id = si.sales_order_id
       ${where}
       ORDER BY si.invoice_date DESC, si.created_at DESC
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
    const body = salesInvoiceCreateSchema.parse(await req.json());
    const headerIdempotency = req.headers.get("idempotency-key") || body.idempotencyKey || null;

    const created = await withTransaction(async (client) => {
      if (headerIdempotency) {
        const dup = await client.query(
          `SELECT * FROM sales_invoices WHERE idempotency_key = $1 LIMIT 1`,
          [headerIdempotency]
        );
        if ((dup.rowCount ?? 0) > 0) return { row: dup.rows[0], replayed: true };
      }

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

      // Always pull HSN & GST rate directly from item master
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

      const invoiceNumber = await nextDocumentNumber(client, "SI", body.invoiceDate);

      const siRes = await client.query(
        `INSERT INTO sales_invoices (
           invoice_number, invoice_date, sales_order_id, customer_id,
           place_of_supply, is_interstate, subtotal, discount_amount,
           taxable_total, cgst_total, sgst_total, igst_total, gst_total,
           round_off, grand_total, status, idempotency_key, remarks, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'DRAFT',$16,$17,$18)
         RETURNING *`,
        [
          invoiceNumber,
          body.invoiceDate,
          body.salesOrderId ?? null,
          body.customerId,
          body.placeOfSupply ?? null,
          body.isInterstate,
          calc.subtotal,
          calc.discountAmount,
          calc.taxableTotal,
          calc.cgstTotal,
          calc.sgstTotal,
          calc.igstTotal,
          calc.gstTotal,
          calc.roundOff,
          calc.grandTotal,
          headerIdempotency,
          body.remarks ?? null,
          user.id,
        ]
      );
      const si = siRes.rows[0];

      for (let i = 0; i < body.lines.length; i++) {
        const l = body.lines[i];
        const c = calc.lines[i];
        const item = itemMap.get(l.itemId)!;
        await client.query(
          `INSERT INTO sales_invoice_lines (
             sales_invoice_id, sales_order_line_id, line_no, item_id,
             sku_snapshot, name_snapshot, hsn_snapshot, gst_rate,
             qty, unit_rate, discount_amount, taxable_value,
             cgst_rate, sgst_rate, igst_rate,
             cgst_amount, sgst_amount, igst_amount, line_total
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`,
          [
            si.id,
            l.salesOrderLineId ?? null,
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
            c.cgstRate,
            c.sgstRate,
            c.igstRate,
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
          entityType: "SALES_INVOICE",
          entityId: si.id,
          newValues: { invoiceNumber, customerId: body.customerId, grandTotal: calc.grandTotal, status: "DRAFT" },
          ipAddress: getClientIp(req),
        },
        client
      );

      // DRAFT Sales Invoice does NOT decrease stock until POSTed
      return { row: si, replayed: false };
    });

    return ok(created.row, { replayed: created.replayed }, created.replayed ? 200 : 201);
  } catch (err) {
    return handleApiError(err);
  }
}
