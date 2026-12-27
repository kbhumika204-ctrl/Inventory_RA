/**
 * Cloud-side Reconciliation Endpoint.
 * Advances dashboard "last_verified_sync_at" ONLY when office totals match cloud totals.
 */
import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { fail, handleApiError, ok } from "@/lib/api-response";
import { verifySyncSignature } from "@/lib/sync-security";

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
      return fail(401, "INVALID_SIGNATURE", check.reason || "Unauthorized.");
    }

    const officeTotals = JSON.parse(rawBody) as {
      skuCount: number;
      totalQtyOnHand: number;
      purchaseTotalInr: number;
      salesTotalInr: number;
    };

    const [itemsRes, piRes, siRes] = await Promise.all([
      query(`SELECT COUNT(*)::int AS sku_count, COALESCE(SUM(qty_on_hand), 0) AS total_qty FROM rep_items`),
      query(`SELECT COALESCE(SUM(grand_total_inr), 0) AS total_inr FROM rep_purchase_invoices WHERE status = 'POSTED'`),
      query(`SELECT COALESCE(SUM(grand_total), 0) AS total_inr FROM rep_sales_invoices WHERE status = 'POSTED'`),
    ]);

    const cloudTotals = {
      skuCount: Number(itemsRes.rows[0].sku_count),
      totalQtyOnHand: Number(Number(itemsRes.rows[0].total_qty).toFixed(4)),
      purchaseTotalInr: Number(Number(piRes.rows[0].total_inr).toFixed(2)),
      salesTotalInr: Number(Number(siRes.rows[0].total_inr).toFixed(2)),
    };

    const matched =
      officeTotals.skuCount === cloudTotals.skuCount &&
      Math.abs(officeTotals.totalQtyOnHand - cloudTotals.totalQtyOnHand) < 0.01 &&
      Math.abs(officeTotals.purchaseTotalInr - cloudTotals.purchaseTotalInr) < 1.0 &&
      Math.abs(officeTotals.salesTotalInr - cloudTotals.salesTotalInr) < 1.0;

    if (matched) {
      await query(
        `INSERT INTO sync_metadata (key, value, updated_at)
         VALUES ('last_verified_sync', $1::jsonb, now())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
        [JSON.stringify({ syncedAt: new Date().toISOString(), status: "SUCCEEDED", totals: cloudTotals })]
      );
    }

    return ok({ matched, officeTotals, cloudTotals });
  } catch (err) {
    return handleApiError(err);
  }
}
