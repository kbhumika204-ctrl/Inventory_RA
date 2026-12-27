"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface SO {
  id: string;
  so_number: string;
  so_date: string;
  customer_name: string;
  is_interstate: boolean;
  grand_total: number;
  status: string;
  line_count: number;
}

interface CustomerOpt {
  id: string;
  code: string;
  name: string;
  state: string | null;
}

interface ItemOpt {
  id: string;
  sku: string;
  name: string;
  gst_rate: number;
  available_stock?: number;
}

interface LineDraft {
  itemId: string;
  sku: string;
  name: string;
  availableStock: number;
  qty: string;
  unitRate: string;
  discountAmount: string;
  gstRate: number;
}

export default function SalesOrdersPage() {
  const [orders, setOrders] = useState<SO[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [soDate, setSoDate] = useState(new Date().toISOString().slice(0, 10));
  const [customerId, setCustomerId] = useState("");
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [isInterstate, setIsInterstate] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>([]);

  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<ItemOpt[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/sales-orders");
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) setOrders(j.data);
  }, []);

  useEffect(() => {
    void load();
    fetch("/api/v1/customers?status=active")
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.data)) setCustomers(j.data);
      })
      .catch(() => {});
  }, [load]);

  useEffect(() => {
    if (!itemQuery.trim()) {
      setItemResults([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/v1/inventory/balances?q=${encodeURIComponent(itemQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((j) => {
          if (Array.isArray(j.data)) {
            setItemResults(
              j.data.map((r: { item_id: string; sku: string; name: string; gst_rate: number; qty_on_hand: number }) => ({
                id: r.item_id,
                sku: r.sku,
                name: r.name,
                gst_rate: Number(r.gst_rate ?? 0),
                available_stock: Number(r.qty_on_hand ?? 0),
              }))
            );
          }
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [itemQuery]);

  async function saveSo() {
    setError(null);
    const res = await fetch("/api/v1/sales-orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        soDate,
        customerId,
        placeOfSupply: placeOfSupply || null,
        isInterstate,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          qty: Number(l.qty),
          unitRate: Number(l.unitRate),
          discountAmount: Number(l.discountAmount || 0),
        })),
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j?.error?.message || "Failed to create Sales Order");
      return;
    }
    setDrawerOpen(false);
    setLines([]);
    await load();
  }

  return (
    <AppShell
      title="Sales Orders"
      subtitle="Shows available stock • Sales Orders NEVER deduct stock until invoiced & posted"
      actions={
        <button
          onClick={() => { setError(null); setDrawerOpen(true); }}
          className="ls-btn-primary"
        >
          <Plus className="h-3.5 w-3.5" /> New Sales Order
        </button>
      }
    >
      <div className="mb-4 flex justify-end">
        <StatusBadge label="Orders Do Not Reduce Stock" tone="blue" />
      </div>

      <div className="overflow-hidden ls-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">SO Number</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Tax Type</th>
              <th className="px-4 py-3 text-right">Total (₹)</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {orders.length === 0 ? (
              <tr><td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">No sales orders yet.</td></tr>
            ) : (
              orders.map((so) => (
                <tr key={so.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--text)]">{so.so_number}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(so.so_date)}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{so.customer_name}</td>
                  <td className="px-4 py-3"><StatusBadge label={so.is_interstate ? "IGST" : "CGST+SGST"} tone="slate" /></td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">₹ {formatNumber(so.grand_total)}</td>
                  <td className="px-4 py-3"><StatusBadge label={so.status} tone={so.status === "CLOSED" ? "emerald" : so.status === "PARTIAL" ? "amber" : "blue"} /></td>
                  <td className="px-4 py-3 text-right">
                    {(so.status === "OPEN" || so.status === "PARTIAL") && (
                      <Link href={`/sales-invoices?soId=${so.id}`} className="text-xs font-semibold text-[var(--link)] hover:underline">
                        Convert to Invoice →
                      </Link>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#1d2438]/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative flex h-full w-full max-w-3xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--card-edge)] px-6 py-4">
              <h2 className="text-base font-semibold text-[var(--text)]">Create Sales Order</h2>
              <button onClick={() => setDrawerOpen(false)}><X className="h-5 w-5 text-[var(--muted)]" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] p-3 text-xs text-[var(--accent-edge)]">
                  <AlertCircle className="h-4 w-4 shrink-0" /><span>{error}</span>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Customer *</label>
                  <select value={customerId} onChange={(e) => {
                    const id = e.target.value;
                    setCustomerId(id);
                    const c = customers.find((x) => x.id === id);
                    if (c?.state) setPlaceOfSupply(c.state);
                  }} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs">
                    <option value="">Select customer…</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">SO Date *</label>
                  <input type="date" value={soDate} onChange={(e) => setSoDate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Place of Supply</label>
                  <input value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)} placeholder="State" className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <input type="checkbox" checked={isInterstate} onChange={(e) => setIsInterstate(e.target.checked)} />
                Inter-state supply (Apply IGST instead of CGST + SGST)
              </label>

              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
                <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder="Search product by SKU or name…" className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs" />
                {itemResults.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--card-edge)] bg-white shadow-lg">
                    {itemResults.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => {
                          setLines([...lines, {
                            itemId: it.id, sku: it.sku, name: it.name,
                            availableStock: Number(it.available_stock ?? 0),
                            qty: "1", unitRate: "0", discountAmount: "0", gstRate: it.gst_rate,
                          }]);
                          setItemQuery("");
                          setItemResults([]);
                        }}
                        className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-[var(--soft)]"
                      >
                        <span><strong className="font-mono">{it.sku}</strong> — {it.name}</span>
                        <span className={Number(it.available_stock ?? 0) > 0 ? "text-[var(--link)] font-semibold" : "text-[var(--accent)]"}>
                          Stock: {it.available_stock ?? 0}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--card-edge)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-light)] text-[10px] uppercase text-[var(--muted)]">
                    <tr>
                      <th className="px-2 py-2">Product</th>
                      <th className="px-2 py-2 text-right">Avail.</th>
                      <th className="px-2 py-2">Qty</th>
                      <th className="px-2 py-2">Rate (₹)</th>
                      <th className="px-2 py-2">Disc (₹)</th>
                      <th className="px-2 py-2">GST%</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--card-edge)]">
                    {lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="px-2 py-2"><div className="font-mono font-semibold">{l.sku}</div><div className="text-[10px] text-[var(--muted)]">{l.name}</div></td>
                        <td className="px-2 py-2 text-right font-mono text-[var(--link)]">{l.availableStock}</td>
                        <td className="px-2 py-2"><input type="number" value={l.qty} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, qty: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2"><input type="number" value={l.unitRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, unitRate: e.target.value }; setLines(n); }} className="w-20 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2"><input type="number" value={l.discountAmount} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, discountAmount: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2 font-mono">{l.gstRate}%</td>
                        <td className="px-2 py-2 text-right"><button onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-[var(--accent)]"><Trash2 className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--card-edge)] px-6 py-4">
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg border border-[var(--card-edge)] px-4 py-2 text-xs font-medium">Cancel</button>
              <button onClick={saveSo} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">Save Sales Order</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
