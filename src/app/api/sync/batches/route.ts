/**
 * Cloud-side One-Way Sync Ingestion Endpoint (Idempotent + HMAC-SHA256 Verified).
 * Accepts sanitized reporting batches from the Office Server only.
 * Never accepts vendor bank_details, passwords, or session records.
 */
import type { NextRequest } from "next/server";
import { withTransaction } from "@/lib/db";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { computeBatchChecksum, verifySyncSignature } from "@/lib/sync-security";

export async function POST(req: NextRequest) {
  try {
    const secret = process.env.CLOUD_SYNC_SECRET;
    if (!secret) {
      return fail(503, "SYNC_NOT_CONFIGURED", "CLOUD_SYNC_SECRET is not configured on this server.");
    }

    const rawBody = await req.text();
    const check = verifySyncSignature(
      rawBody,
      req.headers.get("x-sync-timestamp"),
      req.headers.get("x-sync-signature"),
      secret
    );
    if (!check.valid) {
      return fail(401, "INVALID_SIGNATURE", check.reason || "Unauthorized sync payload.");
    }

    const payload = JSON.parse(rawBody) as {
      batchId: string;
      entityType: "items" | "vendors" | "customers" | "purchase_invoices" | "sales_invoices";
      rows: Record<string, unknown>[];
    };

    const checksum = computeBatchChecksum(rawBody);

    const result = await withTransaction(async (client) => {
      // Idempotency check: safe retry never duplicates rows
      const existing = await client.query(
        `SELECT 1 FROM sync_receipts WHERE batch_id = $1`,
        [payload.batchId]
      );
      if ((existing.rowCount ?? 0) > 0) {
        return { skipped: true, applied: 0 };
      }

      let applied = 0;
      for (const r of payload.rows) {
        if (payload.entityType === "items") {
          await client.query(
            `INSERT INTO rep_items (id, sku, name, category_name, color_name, size_name, hsn_code, gst_rate, is_active, qty_on_hand, avg_cost_inr, stock_value_inr, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,now())
             ON CONFLICT (id) DO UPDATE SET
               sku = EXCLUDED.sku, name = EXCLUDED.name, category_name = EXCLUDED.category_name,
               color_name = EXCLUDED.color_name, size_name = EXCLUDED.size_name, hsn_code = EXCLUDED.hsn_code,
               gst_rate = EXCLUDED.gst_rate, is_active = EXCLUDED.is_active, qty_on_hand = EXCLUDED.qty_on_hand,
               avg_cost_inr = EXCLUDED.avg_cost_inr, stock_value_inr = EXCLUDED.stock_value_inr, synced_at = now()`,
            [r.id, r.sku, r.name, r.category_name, r.color_name, r.size_name, r.hsn_code, r.gst_rate, r.is_active, r.qty_on_hand, r.avg_cost_inr, r.stock_value_inr]
          );
          applied++;
        } else if (payload.entityType === "vendors") {
          // Explicitly excludes bank_details
          await client.query(
            `INSERT INTO rep_vendors (id, code, name, gstin, city, state, is_active, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,now())
             ON CONFLICT (id) DO UPDATE SET
               code = EXCLUDED.code, name = EXCLUDED.name, gstin = EXCLUDED.gstin,
               city = EXCLUDED.city, state = EXCLUDED.state, is_active = EXCLUDED.is_active, synced_at = now()`,
            [r.id, r.code, r.name, r.gstin, r.city, r.state, r.is_active]
          );
          applied++;
        } else if (payload.entityType === "customers") {
          await client.query(
            `INSERT INTO rep_customers (id, code, name, gstin, city, state, is_active, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,now())
             ON CONFLICT (id) DO UPDATE SET
               code = EXCLUDED.code, name = EXCLUDED.name, gstin = EXCLUDED.gstin,
               city = EXCLUDED.city, state = EXCLUDED.state, is_active = EXCLUDED.is_active, synced_at = now()`,
            [r.id, r.code, r.name, r.gstin, r.city, r.state, r.is_active]
          );
          applied++;
        } else if (payload.entityType === "purchase_invoices") {
          await client.query(
            `INSERT INTO rep_purchase_invoices (id, invoice_number, vendor_invoice_no, invoice_date, vendor_id, vendor_name, currency_code, subtotal, discount_amount, other_charges, gst_total, grand_total_inr, status, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
             ON CONFLICT (id) DO UPDATE SET
               status = EXCLUDED.status, grand_total_inr = EXCLUDED.grand_total_inr,
               gst_total = EXCLUDED.gst_total, synced_at = now()`,
            [r.id, r.invoice_number, r.vendor_invoice_no, r.invoice_date, r.vendor_id, r.vendor_name, r.currency_code, r.subtotal, r.discount_amount, r.other_charges, r.gst_total, r.grand_total_inr, r.status]
          );
          applied++;
        } else if (payload.entityType === "sales_invoices") {
          await client.query(
            `INSERT INTO rep_sales_invoices (id, invoice_number, invoice_date, customer_id, customer_name, is_interstate, taxable_total, cgst_total, sgst_total, igst_total, gst_total, grand_total, status, synced_at)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,now())
             ON CONFLICT (id) DO UPDATE SET
               status = EXCLUDED.status, grand_total = EXCLUDED.grand_total,
               gst_total = EXCLUDED.gst_total, synced_at = now()`,
            [r.id, r.invoice_number, r.invoice_date, r.customer_id, r.customer_name, r.is_interstate, r.taxable_total, r.cgst_total, r.sgst_total, r.igst_total, r.gst_total, r.grand_total, r.status]
          );
          applied++;
        }
      }

      await client.query(
        `INSERT INTO sync_receipts (batch_id, entity_type, row_count, checksum)
         VALUES ($1, $2, $3, $4)`,
        [payload.batchId, payload.entityType, applied, checksum]
      );

      return { skipped: false, applied };
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
