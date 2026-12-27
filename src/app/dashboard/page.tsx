"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface DashboardData {
  products: { total_products: number; active_products: number };
  inventory: { total_units: number; inventory_value_inr: number };
  purchases: { invoice_count: number; total_inr: number };
  sales: { invoice_count: number; total_inr: number };
  trend: Array<{ day: string; purchases: number; sales: number }>;
  movements: Array<{ movement_type: string; volume: number }>;
  recentTransactions: Array<{
    kind: string;
    doc_no: string;
    doc_date: string;
    amount: number;
    status: string;
  }>;
  lastSync: { syncedAt: string | null; status: string };
}

export default function AnalyticsDashboardPage() {
  const [data, setData] = useState<DashboardData | null>(null);

  useEffect(() => {
    fetch("/api/v1/dashboard")
      .then((r) => r.json())
      .then((j) => {
        if (j?.data) setData(j.data);
      })
      .catch(() => {});
  }, []);

  const maxTrend = Math.max(
    1,
    ...(data?.trend ?? []).map((t) => Math.max(Number(t.purchases), Number(t.sales)))
  );
  const maxMov = Math.max(1, ...(data?.movements ?? []).map((m) => Number(m.volume)));

  return (
    <AppShell
      title="Analytics"
      subtitle="Live figures calculated from your database"
      actions={
        <div
          className="inline-flex items-center gap-2 rounded-full border-2 bg-white px-4 py-2 text-[14px] font-bold"
          style={{ borderColor: "var(--card-edge)", color: "var(--text)" }}
        >
          <RefreshCw className="h-4 w-4" style={{ color: "var(--accent)" }} />
          Last sync: {data?.lastSync?.syncedAt ? formatDateTime(data.lastSync.syncedAt) : "Not synced"}
        </div>
      }
    >
      <div className="ls-kpi-grid mb-8">
        <div className="ls-card ls-card-lift p-6">
          <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>Total products</div>
          <div className="ls-kpi-number mt-2">{data ? formatNumber(data.products.total_products) : "—"}</div>
          <div className="mt-2 text-[14px] font-semibold" style={{ color: "var(--link)" }}>
            {data ? formatNumber(data.products.active_products) : 0} active
          </div>
        </div>
        <div className="ls-card ls-card-lift p-6">
          <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>Inventory value</div>
          <div className="ls-kpi-number mt-2" style={{ fontSize: "38px" }}>
            ₹ {data ? formatNumber(data.inventory.inventory_value_inr) : "—"}
          </div>
          <div className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
            {data ? formatNumber(data.inventory.total_units) : 0} units
          </div>
        </div>
        <div className="ls-card ls-card-lift p-6">
          <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>Posted purchases</div>
          <div className="ls-kpi-number mt-2" style={{ fontSize: "38px" }}>
            ₹ {data ? formatNumber(data.purchases.total_inr) : "—"}
          </div>
          <div className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
            {data?.purchases.invoice_count ?? 0} invoices
          </div>
        </div>
        <div className="ls-card ls-card-lift p-6">
          <div className="text-[15px] font-bold" style={{ color: "var(--muted)" }}>Posted sales</div>
          <div className="ls-kpi-number mt-2" style={{ fontSize: "38px", color: "var(--accent)" }}>
            ₹ {data ? formatNumber(data.sales.total_inr) : "—"}
          </div>
          <div className="mt-2 text-[14px]" style={{ color: "var(--muted)" }}>
            {data?.sales.invoice_count ?? 0} invoices
          </div>
        </div>
      </div>

      <div className="ls-bottom-grid mb-8">
        <section className="ls-card p-6">
          <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[20px] font-extrabold">14-day purchase vs sales</h2>
            <div className="flex items-center gap-4 text-[14px] font-bold">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded" style={{ background: "var(--dark)" }} /> Purchases
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-3 w-3 rounded" style={{ background: "var(--accent)" }} /> Sales
              </span>
            </div>
          </div>
          <div className="flex h-52 items-end gap-2 border-b-2 pb-2" style={{ borderColor: "var(--card-edge)" }}>
            {(data?.trend ?? []).map((t) => (
              <div key={t.day} className="flex flex-1 flex-col items-center gap-1">
                <div className="flex h-44 w-full items-end justify-center gap-1">
                  <div
                    className="w-3 rounded-t-md"
                    style={{ background: "var(--dark)", height: `${Math.max(3, (Number(t.purchases) / maxTrend) * 100)}%` }}
                    title={`Purchases: ₹${formatNumber(t.purchases)}`}
                  />
                  <div
                    className="w-3 rounded-t-md"
                    style={{ background: "var(--accent)", height: `${Math.max(3, (Number(t.sales) / maxTrend) * 100)}%` }}
                    title={`Sales: ₹${formatNumber(t.sales)}`}
                  />
                </div>
                <span className="text-[14px]" style={{ color: "var(--muted)" }}>{t.day.slice(8)}</span>
              </div>
            ))}
          </div>
        </section>

        <section className="ls-card p-6">
          <h2 className="mb-5 text-[20px] font-extrabold">Stock movement</h2>
          <div className="space-y-4">
            {!data || data.movements.length === 0 ? (
              <p className="text-[16px]" style={{ color: "var(--muted)" }}>No stock movements yet.</p>
            ) : (
              data.movements.map((m) => (
                <div key={m.movement_type}>
                  <div className="mb-1 flex justify-between text-[14px] font-bold">
                    <span>{m.movement_type}</span>
                    <span>{formatNumber(m.volume)}</span>
                  </div>
                  <div className="h-3 w-full overflow-hidden rounded-full" style={{ background: "var(--bg)" }}>
                    <div
                      className="h-full rounded-full"
                      style={{ background: "var(--accent)", width: `${Math.max(5, (Number(m.volume) / maxMov) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </section>
      </div>

      <section className="ls-card overflow-hidden">
        <div className="flex items-center justify-between border-b-2 px-6 py-4" style={{ borderColor: "var(--card-edge)" }}>
          <h2 className="text-[20px] font-extrabold">Recent transactions</h2>
          <span className="inline-flex items-center gap-1.5 text-[14px] font-semibold" style={{ color: "var(--muted)" }}>
            <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent)" }} /> Live ledger
          </span>
        </div>
        <div className="table-scroll">
          <table className="w-full min-w-[560px] text-left text-[15px]">
            <thead>
              <tr className="border-b-2 text-[14px] font-bold" style={{ borderColor: "var(--card-edge)", color: "var(--muted)" }}>
                <th className="px-6 py-3">Type</th>
                <th className="px-4 py-3">Document #</th>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3 text-right">Amount (₹)</th>
                <th className="px-6 py-3">Status</th>
              </tr>
            </thead>
            <tbody>
              {!data || data.recentTransactions.length === 0 ? (
                <tr><td colSpan={5} className="px-6 py-10 text-center" style={{ color: "var(--muted)" }}>No transactions yet.</td></tr>
              ) : (
                data.recentTransactions.map((tx, i) => (
                  <tr key={i} className="border-b last:border-b-0" style={{ borderColor: "var(--card-edge)" }}>
                    <td className="px-6 py-3.5"><StatusBadge label={tx.kind} tone={tx.kind === "SALES" ? "rose" : "slate"} /></td>
                    <td className="px-4 py-3.5 font-bold">{tx.doc_no}</td>
                    <td className="px-4 py-3.5" style={{ color: "var(--muted)" }}>{formatDateTime(tx.doc_date)}</td>
                    <td className="px-4 py-3.5 text-right font-bold">₹ {formatNumber(tx.amount)}</td>
                    <td className="px-6 py-3.5"><StatusBadge label={tx.status} tone={tx.status === "POSTED" ? "emerald" : "amber"} /></td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </AppShell>
  );
}
