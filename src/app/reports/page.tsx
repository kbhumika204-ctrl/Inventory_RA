"use client";

import { useCallback, useEffect, useState } from "react";
import { FileDown, FileSpreadsheet, Printer } from "lucide-react";
import { AppShell } from "@/components/AppShell";

const REPORT_LIST = [
  { key: "current-stock", group: "Inventory", label: "Current Stock" },
  { key: "stock-valuation", group: "Inventory", label: "Stock Valuation" },
  { key: "stock-movement", group: "Inventory", label: "Stock Movement" },
  { key: "purchase-history", group: "Purchase", label: "Purchase History" },
  { key: "purchase-vendor-wise", group: "Purchase", label: "Vendor-Wise Purchases" },
  { key: "purchase-date-wise", group: "Purchase", label: "Date-Wise Purchases" },
  { key: "purchase-gst", group: "Purchase", label: "Purchase GST Summary" },
  { key: "sales-history", group: "Sales", label: "Sales History" },
  { key: "sales-customer-wise", group: "Sales", label: "Customer-Wise Sales" },
  { key: "sales-date-wise", group: "Sales", label: "Date-Wise Sales" },
  { key: "sales-gst", group: "Sales", label: "Sales GST Summary" },
];

interface ReportData {
  title: string;
  columns: Array<{ key: string; label: string; align?: "left" | "right" }>;
  rows: Record<string, unknown>[];
  summary?: Record<string, string | number>;
}

export default function ReportsPage() {
  const [reportType, setReportType] = useState("current-stock");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");
  const [data, setData] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);

  const buildQuery = useCallback(() => {
    const sp = new URLSearchParams();
    if (from) sp.set("from", from);
    if (to) sp.set("to", to);
    if (q.trim()) sp.set("q", q.trim());
    return sp.toString();
  }, [from, to, q]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/reports/${reportType}?${buildQuery()}`);
      const j = await res.json();
      if (res.ok) setData(j.data);
    } finally {
      setLoading(false);
    }
  }, [reportType, buildQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  const qs = buildQuery();

  return (
    <AppShell
      title="Reports & Exports"
      subtitle="Inventory, Purchase & Sales reports • Excel (.xlsx), PDF (.pdf), and Print"
      actions={
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <a
            href={`/api/v1/reports/${reportType}/export?format=xlsx&${qs}`}
            className="ls-btn-secondary !h-[44px] !rounded-[14px] !px-4"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" /> Excel
          </a>
          <a
            href={`/api/v1/reports/${reportType}/export?format=pdf&${qs}`}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--card-edge)] bg-white px-3 py-2 text-xs font-semibold text-[var(--text)] hover:bg-[var(--bg-light)]"
          >
            <FileDown className="h-3.5 w-3.5" /> PDF
          </a>
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--dark)] px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
          >
            <Printer className="h-3.5 w-3.5" /> Print
          </button>
        </div>
      }
    >
      <div className="mb-4 grid gap-3 ls-card p-4 sm:grid-cols-5 print:hidden">
        <select
          value={reportType}
          onChange={(e) => setReportType(e.target.value)}
          className="rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs font-medium sm:col-span-2"
        >
          {["Inventory", "Purchase", "Sales"].map((group) => (
            <optgroup key={group} label={`${group} Reports`}>
              {REPORT_LIST.filter((r) => r.group === group).map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter SKU / name…" className="rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
      </div>

      {data?.summary && (
        <div className="mb-4 flex flex-wrap gap-3">
          {Object.entries(data.summary).map(([k, v]) => (
            <div key={k} className="rounded-lg border border-[var(--card-edge)] bg-white px-4 py-2.5">
              <div className="text-[10px] uppercase tracking-wide text-[var(--muted)]">{k}</div>
              <div className="font-mono text-sm font-semibold text-[var(--text)]">{String(v)}</div>
            </div>
          ))}
        </div>
      )}

      <div className="overflow-hidden ls-card">
        <div className="border-b border-[var(--card-edge)] px-5 py-3 flex items-center justify-between">
          <h2 className="text-sm font-semibold text-[var(--text)]">{data?.title || "Report"}</h2>
          <span className="text-[11px] text-[var(--muted)]">{loading ? "Loading…" : `${data?.rows.length ?? 0} rows`}</span>
        </div>
        <div className="table-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
              <tr>
                {data?.columns.map((c) => (
                  <th key={c.key} className={`px-4 py-2.5 ${c.align === "right" ? "text-right" : ""}`}>
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--card-edge)]">
              {!data || data.rows.length === 0 ? (
                <tr>
                  <td colSpan={data?.columns.length || 1} className="px-4 py-10 text-center text-[var(--muted)]">
                    No records match the selected filters.
                  </td>
                </tr>
              ) : (
                data.rows.map((row, idx) => (
                  <tr key={idx} className="hover:bg-[var(--bg-light)]">
                    {data.columns.map((c) => {
                      const val = row[c.key];
                      const display =
                        val === null || val === undefined
                          ? "—"
                          : typeof val === "string" && /^\d{4}-\d{2}-\d{2}T/.test(val)
                          ? val.slice(0, 10)
                          : String(val);
                      return (
                        <td
                          key={c.key}
                          className={`px-4 py-2 ${c.align === "right" ? "text-right font-mono" : ""}`}
                        >
                          {display}
                        </td>
                      );
                    })}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </AppShell>
  );
}
