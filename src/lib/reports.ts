import { query } from "@/lib/db";

export interface ReportFilter {
  from?: string | null;
  to?: string | null;
  q?: string | null;
  vendorId?: string | null;
  customerId?: string | null;
  limit?: number;
}

export interface ReportResult {
  title: string;
  columns: Array<{ key: string; label: string; align?: "left" | "right" }>;
  rows: Record<string, unknown>[];
  summary?: Record<string, string | number>;
}

export type ReportType =
  | "current-stock"
  | "stock-valuation"
  | "stock-movement"
  | "purchase-history"
  | "purchase-vendor-wise"
  | "purchase-date-wise"
  | "purchase-gst"
  | "sales-history"
  | "sales-customer-wise"
  | "sales-date-wise"
  | "sales-gst";

export async function runReport(type: ReportType, f: ReportFilter): Promise<ReportResult> {
  const limit = Math.min(Math.max(Number(f.limit ?? 500), 1), 5000);
  const from = f.from || null;
  const to = f.to || null;
  const q = (f.q || "").trim();

  switch (type) {
    case "current-stock":
    case "stock-valuation": {
      const where: string[] = [];
      const params: unknown[] = [];
      if (q) {
        params.push(`%${q}%`);
        where.push(`(i.sku ILIKE $${params.length} OR i.name ILIKE $${params.length})`);
      }
      params.push(limit);
      const wc = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const res = await query(
        `SELECT i.sku, i.name, c.name AS category_name,
                COALESCE(sb.qty_on_hand, 0) AS qty_on_hand,
                COALESCE(sb.avg_cost_inr, 0) AS avg_cost_inr,
                ROUND(COALESCE(sb.qty_on_hand, 0) * COALESCE(sb.avg_cost_inr, 0), 2) AS stock_value_inr
         FROM items i
         JOIN sku_categories c ON c.id = i.category_id
         LEFT JOIN stock_balances sb ON sb.item_id = i.id
         ${wc}
         ORDER BY stock_value_inr DESC, i.sku ASC
         LIMIT $${params.length}`,
        params
      );
      const totalValue = res.rows.reduce((s, r) => s + Number(r.stock_value_inr ?? 0), 0);
      const totalQty = res.rows.reduce((s, r) => s + Number(r.qty_on_hand ?? 0), 0);
      return {
        title: type === "stock-valuation" ? "Stock Valuation Report" : "Current Stock Report",
        columns: [
          { key: "sku", label: "SKU" },
          { key: "name", label: "Product" },
          { key: "category_name", label: "Category" },
          { key: "qty_on_hand", label: "On Hand", align: "right" },
          { key: "avg_cost_inr", label: "Avg Cost (INR)", align: "right" },
          { key: "stock_value_inr", label: "Valuation (INR)", align: "right" },
        ],
        rows: res.rows,
        summary: {
          "Total Units": Number(totalQty.toFixed(2)),
          "Total Valuation (INR)": Number(totalValue.toFixed(2)),
        },
      };
    }

    case "stock-movement": {
      const where: string[] = [];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`sl.movement_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`sl.movement_date < ($${params.length}::date + INTERVAL '1 day')`); }
      if (q) { params.push(`%${q}%`); where.push(`(i.sku ILIKE $${params.length} OR i.name ILIKE $${params.length})`); }
      params.push(limit);
      const wc = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const res = await query(
        `SELECT sl.movement_date, i.sku, i.name, sl.movement_type, sl.qty_delta, sl.source_doc_no, sl.remarks
         FROM stock_ledger sl
         JOIN items i ON i.id = sl.item_id
         ${wc}
         ORDER BY sl.movement_date DESC, sl.id DESC
         LIMIT $${params.length}`,
        params
      );
      return {
        title: "Stock Movement Report",
        columns: [
          { key: "movement_date", label: "Date" },
          { key: "sku", label: "SKU" },
          { key: "name", label: "Product" },
          { key: "movement_type", label: "Type" },
          { key: "qty_delta", label: "Qty Delta", align: "right" },
          { key: "source_doc_no", label: "Document" },
          { key: "remarks", label: "Remarks" },
        ],
        rows: res.rows,
      };
    }

    case "purchase-history":
    case "purchase-gst": {
      const where: string[] = [`pi.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`pi.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`pi.invoice_date <= $${params.length}::date`); }
      if (f.vendorId) { params.push(f.vendorId); where.push(`pi.vendor_id = $${params.length}`); }
      params.push(limit);
      const res = await query(
        `SELECT pi.invoice_number, pi.vendor_invoice_no, pi.invoice_date, v.name AS vendor_name,
                pi.currency_code, pi.subtotal, pi.discount_amount, pi.other_charges,
                pi.gst_total, pi.grand_total_inr
         FROM purchase_invoices pi
         JOIN vendors v ON v.id = pi.vendor_id
         WHERE ${where.join(" AND ")}
         ORDER BY pi.invoice_date DESC
         LIMIT $${params.length}`,
        params
      );
      const total = res.rows.reduce((s, r) => s + Number(r.grand_total_inr ?? 0), 0);
      const gst = res.rows.reduce((s, r) => s + Number(r.gst_total ?? 0), 0);
      return {
        title: type === "purchase-gst" ? "Purchase GST Summary" : "Purchase History Report",
        columns: [
          { key: "invoice_number", label: "Invoice #" },
          { key: "vendor_invoice_no", label: "Vendor Inv #" },
          { key: "invoice_date", label: "Date" },
          { key: "vendor_name", label: "Vendor" },
          { key: "subtotal", label: "Subtotal", align: "right" },
          { key: "discount_amount", label: "Discount", align: "right" },
          { key: "other_charges", label: "Charges", align: "right" },
          { key: "gst_total", label: "GST", align: "right" },
          { key: "grand_total_inr", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
        summary: {
          "Invoices": res.rows.length,
          "GST Total": Number(gst.toFixed(2)),
          "Grand Total (INR)": Number(total.toFixed(2)),
        },
      };
    }

    case "purchase-vendor-wise": {
      const where: string[] = [`pi.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`pi.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`pi.invoice_date <= $${params.length}::date`); }
      const res = await query(
        `SELECT v.code AS vendor_code, v.name AS vendor_name,
                COUNT(*)::int AS invoice_count,
                SUM(pi.gst_total) AS gst_total,
                SUM(pi.grand_total_inr) AS total_inr
         FROM purchase_invoices pi
         JOIN vendors v ON v.id = pi.vendor_id
         WHERE ${where.join(" AND ")}
         GROUP BY v.code, v.name
         ORDER BY total_inr DESC`,
        params
      );
      return {
        title: "Vendor-Wise Purchase Summary",
        columns: [
          { key: "vendor_code", label: "Code" },
          { key: "vendor_name", label: "Vendor" },
          { key: "invoice_count", label: "Invoices", align: "right" },
          { key: "gst_total", label: "GST", align: "right" },
          { key: "total_inr", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
      };
    }

    case "purchase-date-wise": {
      const where: string[] = [`pi.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`pi.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`pi.invoice_date <= $${params.length}::date`); }
      const res = await query(
        `SELECT pi.invoice_date, COUNT(*)::int AS invoice_count,
                SUM(pi.gst_total) AS gst_total, SUM(pi.grand_total_inr) AS total_inr
         FROM purchase_invoices pi
         WHERE ${where.join(" AND ")}
         GROUP BY pi.invoice_date
         ORDER BY pi.invoice_date DESC`,
        params
      );
      return {
        title: "Date-Wise Purchase Summary",
        columns: [
          { key: "invoice_date", label: "Date" },
          { key: "invoice_count", label: "Invoices", align: "right" },
          { key: "gst_total", label: "GST", align: "right" },
          { key: "total_inr", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
      };
    }

    case "sales-history":
    case "sales-gst": {
      const where: string[] = [`si.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`si.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`si.invoice_date <= $${params.length}::date`); }
      if (f.customerId) { params.push(f.customerId); where.push(`si.customer_id = $${params.length}`); }
      params.push(limit);
      const res = await query(
        `SELECT si.invoice_number, si.invoice_date, c.name AS customer_name,
                si.taxable_total, si.cgst_total, si.sgst_total, si.igst_total, si.grand_total
         FROM sales_invoices si
         JOIN customers c ON c.id = si.customer_id
         WHERE ${where.join(" AND ")}
         ORDER BY si.invoice_date DESC
         LIMIT $${params.length}`,
        params
      );
      const total = res.rows.reduce((s, r) => s + Number(r.grand_total ?? 0), 0);
      return {
        title: type === "sales-gst" ? "Sales GST Summary" : "Sales History Report",
        columns: [
          { key: "invoice_number", label: "Invoice #" },
          { key: "invoice_date", label: "Date" },
          { key: "customer_name", label: "Customer" },
          { key: "taxable_total", label: "Taxable", align: "right" },
          { key: "cgst_total", label: "CGST", align: "right" },
          { key: "sgst_total", label: "SGST", align: "right" },
          { key: "igst_total", label: "IGST", align: "right" },
          { key: "grand_total", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
        summary: {
          "Invoices": res.rows.length,
          "Grand Total (INR)": Number(total.toFixed(2)),
        },
      };
    }

    case "sales-customer-wise": {
      const where: string[] = [`si.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`si.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`si.invoice_date <= $${params.length}::date`); }
      const res = await query(
        `SELECT c.code AS customer_code, c.name AS customer_name,
                COUNT(*)::int AS invoice_count,
                SUM(si.taxable_total) AS taxable_total,
                SUM(si.gst_total) AS gst_total,
                SUM(si.grand_total) AS grand_total
         FROM sales_invoices si
         JOIN customers c ON c.id = si.customer_id
         WHERE ${where.join(" AND ")}
         GROUP BY c.code, c.name
         ORDER BY grand_total DESC`,
        params
      );
      return {
        title: "Customer-Wise Sales Summary",
        columns: [
          { key: "customer_code", label: "Code" },
          { key: "customer_name", label: "Customer" },
          { key: "invoice_count", label: "Invoices", align: "right" },
          { key: "taxable_total", label: "Taxable", align: "right" },
          { key: "gst_total", label: "GST", align: "right" },
          { key: "grand_total", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
      };
    }

    case "sales-date-wise": {
      const where: string[] = [`si.status = 'POSTED'`];
      const params: unknown[] = [];
      if (from) { params.push(from); where.push(`si.invoice_date >= $${params.length}::date`); }
      if (to) { params.push(to); where.push(`si.invoice_date <= $${params.length}::date`); }
      const res = await query(
        `SELECT si.invoice_date, COUNT(*)::int AS invoice_count,
                SUM(si.taxable_total) AS taxable_total,
                SUM(si.gst_total) AS gst_total,
                SUM(si.grand_total) AS grand_total
         FROM sales_invoices si
         WHERE ${where.join(" AND ")}
         GROUP BY si.invoice_date
         ORDER BY si.invoice_date DESC`,
        params
      );
      return {
        title: "Date-Wise Sales Summary",
        columns: [
          { key: "invoice_date", label: "Date" },
          { key: "invoice_count", label: "Invoices", align: "right" },
          { key: "taxable_total", label: "Taxable", align: "right" },
          { key: "gst_total", label: "GST", align: "right" },
          { key: "grand_total", label: "Total (INR)", align: "right" },
        ],
        rows: res.rows,
      };
    }
  }
}
