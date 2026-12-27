import type { NextRequest } from "next/server";
import { query, withTransaction } from "@/lib/db";
import { getClientIp, requirePermission } from "@/lib/auth";
import { writeAuditLog } from "@/lib/audit";
import { handleApiError, ok } from "@/lib/api-response";
import { purchaseInvoiceCreateSchema } from "@/lib/validators";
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
      where.push(`pi.status = $${params.length}`);
    }
    if (q) {
      params.push(`%${q}%`);
      const p = `$${params.length}`;
      where.push(`(pi.invoice_number ILIKE ${p} OR pi.vendor_invoice_no ILIKE ${p} OR v.name ILIKE ${p})`);
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";
    const res = await query(
      `SELECT
         pi.id, pi.invoice_number, pi.vendor_invoice_no, pi.invoice_date,
         pi.currency_code, pi.exchange_rate, pi.subtotal, pi.discount_amount,
         pi.other_charges, pi.gst_total, pi.grand_total, pi.grand_total_inr,
         pi.vendor_invoice_total, pi.status, pi.posted_at, pi.created_at,
         v.id AS vendor_id, v.code AS vendor_code, v.name AS vendor_name,
         po.id AS purchase_order_id, po.po_number,
         (SELECT COUNT(*)::int FROM purchase_invoice_lines l WHERE l.purchase_invoice_id = pi.id) AS line_count
       FROM purchase_invoices pi
       JOIN vendors v ON v.id = pi.vendor_id
       LEFT JOIN purchase_orders po ON po.id = pi.purchase_order_id
       ${whereClause}
       ORDER BY pi.invoice_date DESC, pi.created_at DESC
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
    const body = purchaseInvoiceCreateSchema.parse(await req.json());
    const headerIdempotency = req.headers.get("idempotency-key") || body.idempotencyKey || null;

    const created = await withTransaction(async (client) => {
      // Idempotency guard against double submits
      if (headerIdempotency) {
        const dup = await client.query(
          `SELECT * FROM purchase_invoices WHERE idempotency_key = $1 LIMIT 1`,
          [headerIdempotency]
        );
        if ((dup.rowCount ?? 0) > 0) {
          return { row: dup.rows[0], replayed: true };
        }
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
            // Default HSN & GST automatically from item master
            gstRate: l.gstRate !== undefined ? l.gstRate : Number(item.gst_rate),
          };
        }),
        body.charges,
        body.exchangeRate,
        body.docDiscount
      );

      const invoiceNumber = await nextDocumentNumber(client, "PI", body.invoiceDate);

      const piRes = await client.query(
        `INSERT INTO purchase_invoices (
           invoice_number, vendor_invoice_no, vendor_invoice_date, invoice_date,
           purchase_order_id, vendor_id, currency_code, exchange_rate,
           subtotal, discount_amount, other_charges, gst_total,
           grand_total, vendor_invoice_total, grand_total_inr,
           status, idempotency_key, remarks, created_by
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,'DRAFT',$16,$17,$18)
         RETURNING *`,
        [
          invoiceNumber,
          body.vendorInvoiceNo,
          body.vendorInvoiceDate ?? null,
          body.invoiceDate,
          body.purchaseOrderId ?? null,
          body.vendorId,
          body.currencyCode,
          body.exchangeRate,
          calc.subtotal,
          calc.discountAmount,
          calc.otherCharges,
          calc.gstTotal,
          calc.grandTotal,
          body.vendorInvoiceTotal ?? null,
          calc.grandTotalInr,
          headerIdempotency,
          body.remarks ?? null,
          user.id,
        ]
      );
      const pi = piRes.rows[0];

      for (let i = 0; i < body.lines.length; i++) {
        const l = body.lines[i];
        const c = calc.lines[i];
        const item = itemMap.get(l.itemId)!;
        await client.query(
          `INSERT INTO purchase_invoice_lines (
             purchase_invoice_id, purchase_order_line_id, line_no, item_id,
             sku_snapshot, name_snapshot, hsn_snapshot, gst_rate,
             qty, unit_rate, discount_amount, taxable_value, gst_amount,
             line_total, unit_cost_inr
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [
            pi.id,
            l.purchaseOrderLineId ?? null,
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
            c.unitCostInr,
          ]
        );
      }

      for (const ch of calc.charges) {
        await client.query(
          `INSERT INTO purchase_invoice_charges (purchase_invoice_id, charge_name, amount, gst_rate, gst_amount)
           VALUES ($1,$2,$3,$4,$5)`,
          [pi.id, ch.chargeName, ch.amount, ch.gstRate, ch.gstAmount]
        );
      }

      await writeAuditLog(
        {
          userId: user.id,
          userEmail: user.email,
          action: "CREATE",
          entityType: "PURCHASE_INVOICE",
          entityId: pi.id,
          newValues: {
            invoiceNumber,
            vendorInvoiceNo: body.vendorInvoiceNo,
            grandTotal: calc.grandTotal,
            grandTotalInr: calc.grandTotalInr,
            status: "DRAFT",
          },
          ipAddress: getClientIp(req),
        },
        client
      );

      // DRAFT Purchase Invoice does NOT increase stock until POSTed
      return { row: pi, replayed: false };
    });

    return ok(created.row, { replayed: created.replayed }, created.replayed ? 200 : 201);
  } catch (err) {
    return handleApiError(err);
  }
}
