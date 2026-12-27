import ExcelJS from "exceljs";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { NextResponse, type NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError } from "@/lib/api-response";
import { runReport, type ReportType } from "@/lib/reports";

const ALLOWED_TYPES = new Set<string>([
  "current-stock",
  "stock-valuation",
  "stock-movement",
  "purchase-history",
  "purchase-vendor-wise",
  "purchase-date-wise",
  "purchase-gst",
  "sales-history",
  "sales-customer-wise",
  "sales-date-wise",
  "sales-gst",
]);

type RouteContext = { params: Promise<{ type: string }> };

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "inventory.read");
    const { type } = await ctx.params;
    if (!ALLOWED_TYPES.has(type)) {
      return fail(404, "UNKNOWN_REPORT", `Unknown report type: ${type}`);
    }

    const sp = req.nextUrl.searchParams;
    const format = (sp.get("format") || "xlsx").toLowerCase();
    const report = await runReport(type as ReportType, {
      from: sp.get("from"),
      to: sp.get("to"),
      q: sp.get("q"),
      vendorId: sp.get("vendorId"),
      customerId: sp.get("customerId"),
      limit: 5000,
    });

    if (format === "pdf") {
      const pdf = await PDFDocument.create();
      const font = await pdf.embedFont(StandardFonts.Helvetica);
      const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
      const page = pdf.addPage([842, 595]); // Landscape A4 for tabular reports

      page.drawText(report.title, { x: 32, y: 555, size: 15, font: bold, color: rgb(0.06, 0.09, 0.16) });
      page.drawText(`Generated: ${new Date().toISOString().slice(0, 19).replace("T", " ")} UTC • Rows: ${report.rows.length}`, {
        x: 32, y: 538, size: 8, font, color: rgb(0.4, 0.45, 0.55),
      });

      const colCount = Math.max(1, report.columns.length);
      const colW = Math.floor(778 / colCount);
      let y = 510;
      page.drawRectangle({ x: 30, y: y - 5, width: 782, height: 18, color: rgb(0.94, 0.96, 0.98) });
      report.columns.forEach((col, i) => {
        page.drawText(col.label.slice(0, 18), { x: 34 + i * colW, y, size: 7.5, font: bold, color: rgb(0.1, 0.12, 0.18) });
      });

      y -= 18;
      for (const row of report.rows.slice(0, 28)) {
        report.columns.forEach((col, i) => {
          const raw = row[col.key];
          const text = raw === null || raw === undefined ? "-" : String(raw).slice(0, 20);
          page.drawText(text, { x: 34 + i * colW, y, size: 7, font, color: rgb(0.15, 0.2, 0.28) });
        });
        y -= 15;
        if (y < 40) break;
      }

      const bytes = await pdf.save();
      return new NextResponse(Buffer.from(bytes), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `attachment; filename="${type}.pdf"`,
        },
      });
    }

    // Default: Excel (.xlsx) export
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "LedgerStock ERP";
    const sheet = workbook.addWorksheet(report.title.slice(0, 31));
    sheet.columns = report.columns.map((c) => ({
      header: c.label,
      key: c.key,
      width: 20,
    }));
    for (const row of report.rows) {
      sheet.addRow(row);
    }
    const headerRow = sheet.getRow(1);
    headerRow.font = { bold: true };

    const buffer = await workbook.xlsx.writeBuffer();
    return new NextResponse(Buffer.from(buffer), {
      status: 200,
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="${type}.xlsx"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
