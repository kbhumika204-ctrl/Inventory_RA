import type { NextRequest } from "next/server";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { handleApiError, ok } from "@/lib/api-response";

export async function GET(req: NextRequest) {
  try {
    await requirePermission(req, "reports.gst");
    const fromDate = req.nextUrl.searchParams.get("from") || null;
    const toDate = req.nextUrl.searchParams.get("to") || null;

    const where: string[] = [`si.status = 'POSTED'`];
    const params: unknown[] = [];

    if (fromDate) {
      params.push(fromDate);
      where.push(`si.invoice_date >= $${params.length}::date`);
    }
    if (toDate) {
      params.push(toDate);
      where.push(`si.invoice_date <= $${params.length}::date`);
    }
    const whereClause = `WHERE ${where.join(" AND ")}`;

    const [totalsRes, hsnRes, rateRes, invoiceRes] = await Promise.all([
      query(
        `SELECT
           COUNT(*)::int AS invoice_count,
           COALESCE(SUM(si.taxable_total), 0) AS taxable_total,
           COALESCE(SUM(si.cgst_total), 0) AS cgst_total,
           COALESCE(SUM(si.sgst_total), 0) AS sgst_total,
           COALESCE(SUM(si.igst_total), 0) AS igst_total,
           COALESCE(SUM(si.gst_total), 0) AS gst_total,
           COALESCE(SUM(si.grand_total), 0) AS grand_total
         FROM sales_invoices si
         ${whereClause}`,
        params
      ),
      query(
        `SELECT
           COALESCE(l.hsn_snapshot, 'UNASSIGNED') AS hsn_code,
           l.gst_rate,
           SUM(l.qty) AS total_qty,
           SUM(l.taxable_value) AS taxable_value,
           SUM(l.cgst_amount) AS cgst_amount,
           SUM(l.sgst_amount) AS sgst_amount,
           SUM(l.igst_amount) AS igst_amount,
           SUM(l.line_total) AS total_value
         FROM sales_invoice_lines l
         JOIN sales_invoices si ON si.id = l.sales_invoice_id
         ${whereClause}
         GROUP BY COALESCE(l.hsn_snapshot, 'UNASSIGNED'), l.gst_rate
         ORDER BY hsn_code ASC, l.gst_rate ASC`,
        params
      ),
      query(
        `SELECT
           l.gst_rate,
           SUM(l.taxable_value) AS taxable_value,
           SUM(l.cgst_amount) AS cgst_amount,
           SUM(l.sgst_amount) AS sgst_amount,
           SUM(l.igst_amount) AS igst_amount,
           SUM(l.cgst_amount + l.sgst_amount + l.igst_amount) AS total_gst
         FROM sales_invoice_lines l
         JOIN sales_invoices si ON si.id = l.sales_invoice_id
         ${whereClause}
         GROUP BY l.gst_rate
         ORDER BY l.gst_rate ASC`,
        params
      ),
      query(
        `SELECT
           si.invoice_number, si.invoice_date, c.name AS customer_name, c.gstin AS customer_gstin,
           si.is_interstate, si.taxable_total, si.cgst_total, si.sgst_total, si.igst_total, si.grand_total
         FROM sales_invoices si
         JOIN customers c ON c.id = si.customer_id
         ${whereClause}
         ORDER BY si.invoice_date DESC, si.invoice_number DESC
         LIMIT 200`,
        params
      ),
    ]);

    return ok({
      caVerificationNote: "Verify all GST rates, place-of-supply rules, and HSN summaries with the client's Chartered Accountant (CA) before filing.",
      totals: totalsRes.rows[0],
      hsnSummary: hsnRes.rows,
      rateSummary: rateRes.rows,
      invoices: invoiceRes.rows,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
