import type { NextRequest } from "next/server";
import { requirePermission } from "@/lib/auth";
import { fail, handleApiError, ok } from "@/lib/api-response";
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
    const report = await runReport(type as ReportType, {
      from: sp.get("from"),
      to: sp.get("to"),
      q: sp.get("q"),
      vendorId: sp.get("vendorId"),
      customerId: sp.get("customerId"),
      limit: Number(sp.get("limit") ?? 500),
    });

    return ok(report);
  } catch (err) {
    return handleApiError(err);
  }
}
