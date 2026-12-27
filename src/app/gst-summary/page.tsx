"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface GstData {
  caVerificationNote: string;
  totals: {
    invoice_count: number;
    taxable_total: number;
    cgst_total: number;
    sgst_total: number;
    igst_total: number;
    gst_total: number;
    grand_total: number;
  };
  hsnSummary: Array<{
    hsn_code: string;
    gst_rate: number;
    total_qty: number;
    taxable_value: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    total_value: number;
  }>;
  rateSummary: Array<{
    gst_rate: number;
    taxable_value: number;
    cgst_amount: number;
    sgst_amount: number;
    igst_amount: number;
    total_gst: number;
  }>;
  invoices: Array<{
    invoice_number: string;
    invoice_date: string;
    customer_name: string;
    customer_gstin: string | null;
    is_interstate: boolean;
    taxable_total: number;
    cgst_total: number;
    sgst_total: number;
    igst_total: number;
    grand_total: number;
  }>;
}

export default function GstSummaryPage() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [data, setData] = useState<GstData | null>(null);

  const load = useCallback(async () => {
    const sp = new URLSearchParams();
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    const res = await fetch(`/api/v1/reports/gst-summary?${sp.toString()}`);
    const j = await res.json();
    if (res.ok) setData(j.data);
  }, [from, to]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AppShell
      title="GST Summary & HSN Report"
      subtitle="Posted sales invoices only • CGST/SGST/IGST & HSN breakdown"
    >
      <div className="mb-4 flex items-center gap-2 rounded-xl border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-3 text-xs text-[var(--text)]">
        <AlertTriangle className="h-4 w-4 shrink-0 text-[var(--accent)]" />
        <span>
          <strong>CA Approval Required:</strong> All GST calculations, place-of-supply rules, and HSN summaries must be verified by the client&apos;s Chartered Accountant (CA) before Phase 3 sign-off and filing.
        </span>
      </div>

      <div className="mb-5 flex flex-wrap items-center gap-3 ls-card p-4 text-xs">
        <label className="flex items-center gap-2">
          <span className="text-[var(--muted)]">From:</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded border border-[var(--card-edge)] px-2.5 py-1.5" />
        </label>
        <label className="flex items-center gap-2">
          <span className="text-[var(--muted)]">To:</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded border border-[var(--card-edge)] px-2.5 py-1.5" />
        </label>
        <button onClick={load} className="rounded-lg bg-[var(--dark)] px-3.5 py-1.5 font-semibold text-white">Apply Filter</button>
      </div>

      {data && (
        <>
          <div className="mb-6 grid gap-4 sm:grid-cols-4">
            <div className="ls-card p-4">
              <div className="text-xs text-[var(--muted)]">Taxable Value (₹)</div>
              <div className="mt-1 text-xl font-semibold text-[var(--text)]">{formatNumber(data.totals.taxable_total)}</div>
            </div>
            <div className="ls-card p-4">
              <div className="text-xs text-[var(--muted)]">CGST + SGST (₹)</div>
              <div className="mt-1 text-xl font-semibold text-[var(--text)]">
                {formatNumber(Number(data.totals.cgst_total) + Number(data.totals.sgst_total))}
              </div>
            </div>
            <div className="ls-card p-4">
              <div className="text-xs text-[var(--muted)]">IGST (₹)</div>
              <div className="mt-1 text-xl font-semibold text-[var(--text)]">{formatNumber(data.totals.igst_total)}</div>
            </div>
            <div className="ls-card p-4">
              <div className="text-xs text-[var(--muted)]">Grand Total (₹) • {data.totals.invoice_count} Inv</div>
              <div className="mt-1 text-xl font-semibold text-[var(--link)]">{formatNumber(data.totals.grand_total)}</div>
            </div>
          </div>

          <div className="mb-6 ls-card overflow-hidden">
            <div className="border-b border-[var(--card-edge)] px-5 py-3 text-sm font-semibold text-[var(--text)]">HSN-Wise Summary</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2.5">HSN</th>
                    <th className="px-4 py-2.5">GST%</th>
                    <th className="px-4 py-2.5 text-right">Qty</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">CGST</th>
                    <th className="px-4 py-2.5 text-right">SGST</th>
                    <th className="px-4 py-2.5 text-right">IGST</th>
                    <th className="px-4 py-2.5 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--card-edge)]">
                  {data.hsnSummary.length === 0 ? (
                    <tr><td colSpan={8} className="px-4 py-6 text-center text-[var(--muted)]">No posted sales invoices in selected period.</td></tr>
                  ) : (
                    data.hsnSummary.map((h, i) => (
                      <tr key={i}>
                        <td className="px-4 py-2 font-mono font-semibold">{h.hsn_code}</td>
                        <td className="px-4 py-2 font-mono">{Number(h.gst_rate)}%</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(h.total_qty)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(h.taxable_value)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(h.cgst_amount)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(h.sgst_amount)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(h.igst_amount)}</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold">{formatNumber(h.total_value)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          <div className="ls-card overflow-hidden">
            <div className="border-b border-[var(--card-edge)] px-5 py-3 text-sm font-semibold text-[var(--text)]">Posted GST Invoice Register</div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                  <tr>
                    <th className="px-4 py-2.5">Invoice #</th>
                    <th className="px-4 py-2.5">Date</th>
                    <th className="px-4 py-2.5">Customer</th>
                    <th className="px-4 py-2.5">GSTIN</th>
                    <th className="px-4 py-2.5 text-right">Taxable</th>
                    <th className="px-4 py-2.5 text-right">CGST</th>
                    <th className="px-4 py-2.5 text-right">SGST</th>
                    <th className="px-4 py-2.5 text-right">IGST</th>
                    <th className="px-4 py-2.5 text-right">Grand Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--card-edge)]">
                  {data.invoices.length === 0 ? (
                    <tr><td colSpan={9} className="px-4 py-6 text-center text-[var(--muted)]">No posted invoices yet.</td></tr>
                  ) : (
                    data.invoices.map((inv) => (
                      <tr key={inv.invoice_number}>
                        <td className="px-4 py-2 font-mono font-semibold">{inv.invoice_number}</td>
                        <td className="px-4 py-2 text-[var(--muted)]">{formatDateTime(inv.invoice_date)}</td>
                        <td className="px-4 py-2">{inv.customer_name}</td>
                        <td className="px-4 py-2 font-mono text-[var(--muted)]">{inv.customer_gstin || "—"}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(inv.taxable_total)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(inv.cgst_total)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(inv.sgst_total)}</td>
                        <td className="px-4 py-2 text-right font-mono">{formatNumber(inv.igst_total)}</td>
                        <td className="px-4 py-2 text-right font-mono font-semibold">₹ {formatNumber(inv.grand_total)}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </AppShell>
  );
}
