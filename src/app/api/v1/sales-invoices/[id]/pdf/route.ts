import { NextResponse, type NextRequest } from "next/server";
import { PDFDocument, rgb, StandardFonts } from "pdf-lib";
import { query } from "@/lib/db";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError } from "@/lib/api-response";

type RouteContext = { params: Promise<{ id: string }> };

function money(val: unknown): string {
  return Number(val ?? 0).toFixed(2);
}

export async function GET(req: NextRequest, ctx: RouteContext) {
  try {
    await requirePermission(req, "sales.read");
    const { id } = await ctx.params;

    const siRes = await query(
      `SELECT si.*, c.name AS customer_name, c.gstin AS customer_gstin,
              c.address_line1, c.city, c.state, c.pincode
       FROM sales_invoices si
       JOIN customers c ON c.id = si.customer_id
       WHERE si.id = $1`,
      [id]
    );
    if (siRes.rowCount === 0) return fail(404, "NOT_FOUND", "Sales invoice not found.");
    const inv = siRes.rows[0];

    const linesRes = await query(
      `SELECT * FROM sales_invoice_lines WHERE sales_invoice_id = $1 ORDER BY line_no ASC`,
      [id]
    );

    // Pure-JS PDF generation (A4: 595 x 842 pt)
    const pdf = await PDFDocument.create();
    const font = await pdf.embedFont(StandardFonts.Helvetica);
    const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const page = pdf.addPage([595, 842]);

    const dark = rgb(0.06, 0.09, 0.16);
    const muted = rgb(0.39, 0.45, 0.55);
    const teal = rgb(0.06, 0.46, 0.43);

    // Header band
    page.drawRectangle({ x: 0, y: 760, width: 595, height: 82, color: dark });
    page.drawText("TAX INVOICE", { x: 40, y: 800, size: 20, font: bold, color: rgb(1, 1, 1) });
    page.drawText(`Status: ${inv.status}`, { x: 40, y: 780, size: 9, font, color: rgb(0.75, 0.85, 0.85) });
    page.drawText(inv.invoice_number, { x: 410, y: 802, size: 12, font: bold, color: rgb(0.4, 0.9, 0.85) });
    page.drawText(`Date: ${String(inv.invoice_date).slice(0, 10)}`, { x: 410, y: 782, size: 9, font, color: rgb(1, 1, 1) });

    // Customer details
    page.drawText("BILL TO", { x: 40, y: 730, size: 8, font: bold, color: muted });
    page.drawText(String(inv.customer_name || ""), { x: 40, y: 714, size: 11, font: bold, color: dark });
    if (inv.customer_gstin) {
      page.drawText(`GSTIN: ${inv.customer_gstin}`, { x: 40, y: 698, size: 9, font, color: dark });
    }
    const addr = [inv.address_line1, inv.city, inv.state, inv.pincode].filter(Boolean).join(", ");
    if (addr) {
      page.drawText(addr.slice(0, 80), { x: 40, y: 684, size: 8.5, font, color: muted });
    }

    page.drawText(`Supply Type: ${inv.is_interstate ? "Inter-State (IGST)" : "Intra-State (CGST + SGST)"}`, {
      x: 340,
      y: 714,
      size: 9,
      font,
      color: dark,
    });
    if (inv.place_of_supply) {
      page.drawText(`Place of Supply: ${inv.place_of_supply}`, { x: 340, y: 698, size: 9, font, color: muted });
    }

    // Line items header
    let y = 650;
    page.drawRectangle({ x: 35, y: y - 6, width: 525, height: 22, color: rgb(0.95, 0.96, 0.98) });
    page.drawText("SKU / Product", { x: 40, y, size: 8, font: bold, color: dark });
    page.drawText("HSN", { x: 235, y, size: 8, font: bold, color: dark });
    page.drawText("Qty", { x: 290, y, size: 8, font: bold, color: dark });
    page.drawText("Rate", { x: 335, y, size: 8, font: bold, color: dark });
    page.drawText("Taxable", { x: 390, y, size: 8, font: bold, color: dark });
    page.drawText("GST%", { x: 455, y, size: 8, font: bold, color: dark });
    page.drawText("Total", { x: 505, y, size: 8, font: bold, color: dark });

    y -= 24;
    for (const l of linesRes.rows) {
      if (y < 140) break;
      page.drawText(`${l.sku_snapshot} - ${String(l.name_snapshot).slice(0, 28)}`, { x: 40, y, size: 8, font, color: dark });
      page.drawText(String(l.hsn_snapshot || "-"), { x: 235, y, size: 8, font, color: muted });
      page.drawText(String(Number(l.qty)), { x: 290, y, size: 8, font, color: dark });
      page.drawText(money(l.unit_rate), { x: 335, y, size: 8, font, color: dark });
      page.drawText(money(l.taxable_value), { x: 390, y, size: 8, font, color: dark });
      page.drawText(`${Number(l.gst_rate)}%`, { x: 455, y, size: 8, font, color: dark });
      page.drawText(money(l.line_total), { x: 505, y, size: 8, font: bold, color: dark });
      y -= 18;
    }

    // Totals box
    const boxY = Math.min(y - 20, 240);
    page.drawLine({ start: { x: 35, y: boxY + 15 }, end: { x: 560, y: boxY + 15 }, thickness: 0.75, color: rgb(0.85, 0.88, 0.92) });

    const drawTotalRow = (label: string, value: string, rowY: number, isBold = false) => {
      page.drawText(label, { x: 370, y: rowY, size: isBold ? 10 : 8.5, font: isBold ? bold : font, color: isBold ? teal : muted });
      page.drawText(`INR ${value}`, { x: 480, y: rowY, size: isBold ? 10 : 8.5, font: isBold ? bold : font, color: isBold ? teal : dark });
    };

    drawTotalRow("Taxable Value:", money(inv.taxable_total), boxY - 6);
    if (inv.is_interstate) {
      drawTotalRow("IGST:", money(inv.igst_total), boxY - 22);
    } else {
      drawTotalRow("CGST:", money(inv.cgst_total), boxY - 22);
      drawTotalRow("SGST:", money(inv.sgst_total), boxY - 38);
    }
    drawTotalRow("Round Off:", money(inv.round_off), boxY - 54);
    drawTotalRow("GRAND TOTAL:", money(inv.grand_total), boxY - 76, true);

    // Footer disclaimer
    page.drawText(
      "Note: Invoice layout & GST breakdown generated by system. Verify format & tax rules with client's Chartered Accountant (CA).",
      { x: 40, y: 36, size: 7.5, font, color: muted }
    );

    const bytes = await pdf.save();
    const safeNo = String(inv.invoice_number).replace(/[^A-Za-z0-9_-]/g, "_");
    return new NextResponse(Buffer.from(bytes), {
      status: 200,
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `attachment; filename="${safeNo}.pdf"`,
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
