"use client";

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Plus, Search, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

type Tab = "balances" | "ledger" | "adjustments";

interface BalanceRow {
  item_id: string;
  sku: string;
  name: string;
  category_name: string;
  qty_on_hand: number;
  avg_cost_inr: number;
  stock_value_inr: number;
  opening_qty: number;
  purchase_qty: number;
  sale_qty: number;
  return_qty: number;
  adj_qty: number;
}

interface LedgerRow {
  id: number;
  sku: string;
  item_name: string;
  movement_type: string;
  qty_delta: number;
  unit_cost_inr: number | null;
  source_doc_type: string;
  source_doc_no: string;
  remarks: string | null;
  movement_date: string;
  created_by_name: string | null;
}

interface AdjRow {
  id: string;
  adj_number: string;
  adj_date: string;
  adj_type: string;
  reason: string;
  status: string;
  line_count: number;
  total_qty_delta: number;
  requested_by_name: string | null;
  approved_by_name: string | null;
}

interface ItemOpt {
  id: string;
  sku: string;
  name: string;
}

export default function InventoryPage() {
  const [tab, setTab] = useState<Tab>("balances");
  const [q, setQ] = useState("");
  const [balances, setBalances] = useState<BalanceRow[]>([]);
  const [totals, setTotals] = useState({ in_stock_skus: 0, total_units: 0, total_valuation_inr: 0 });
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [adjustments, setAdjustments] = useState<AdjRow[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  // Adjustment request form
  const [adjType, setAdjType] = useState<"OPENING" | "ADJUSTMENT" | "RETURN_IN" | "RETURN_OUT">("OPENING");
  const [adjDate, setAdjDate] = useState(new Date().toISOString().slice(0, 10));
  const [reason, setReason] = useState("");
  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<ItemOpt[]>([]);
  const [selectedItem, setSelectedItem] = useState<ItemOpt | null>(null);
  const [qtyDelta, setQtyDelta] = useState("1");
  const [unitCostInr, setUnitCostInr] = useState("0");

  const loadBalances = useCallback(async () => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    const res = await fetch(`/api/v1/inventory/balances?${sp.toString()}`);
    const j = await res.json();
    if (res.ok) {
      setBalances(j.data ?? []);
      if (j.meta?.totals) setTotals(j.meta.totals);
    }
  }, [q]);

  const loadLedger = useCallback(async () => {
    const res = await fetch("/api/v1/inventory/ledger?limit=100");
    const j = await res.json();
    if (res.ok) setLedger(j.data ?? []);
  }, []);

  const loadAdjustments = useCallback(async () => {
    const res = await fetch("/api/v1/inventory/adjustments");
    const j = await res.json();
    if (res.ok) setAdjustments(j.data ?? []);
  }, []);

  useEffect(() => {
    if (tab === "balances") void loadBalances();
    if (tab === "ledger") void loadLedger();
    if (tab === "adjustments") void loadAdjustments();
  }, [tab, loadBalances, loadLedger, loadAdjustments]);

  useEffect(() => {
    if (!itemQuery.trim()) {
      setItemResults([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/v1/items?q=${encodeURIComponent(itemQuery.trim())}&limit=8`)
        .then((r) => r.json())
        .then((j) => {
          if (Array.isArray(j.data)) setItemResults(j.data);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [itemQuery]);

  async function submitAdjustment() {
    setErr(null);
    setMsg(null);
    if (!selectedItem) {
      setErr("Select a product first.");
      return;
    }
    const res = await fetch("/api/v1/inventory/adjustments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        adjDate,
        adjType,
        reason,
        lines: [
          {
            itemId: selectedItem.id,
            qtyDelta: Number(qtyDelta),
            unitCostInr: unitCostInr ? Number(unitCostInr) : null,
          },
        ],
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setErr(j?.error?.message || "Failed to submit request");
      return;
    }
    setMsg(`Request ${j.data.adj_number} submitted for approval. Stock will update only after approval.`);
    setSelectedItem(null);
    setItemQuery("");
    setReason("");
    await loadAdjustments();
  }

  async function approveAdj(id: string) {
    setErr(null);
    setMsg(null);
    const res = await fetch(`/api/v1/inventory/adjustments/${id}/approve`, { method: "POST" });
    const j = await res.json();
    if (!res.ok) {
      setErr(j?.error?.message || "Approval failed");
      return;
    }
    setMsg(`Approved ${j.data.adj_number} — stock ledger updated atomically.`);
    await loadAdjustments();
    await loadBalances();
  }

  async function rejectAdj(id: string) {
    const rejectionReason = window.prompt("Enter rejection reason:");
    if (!rejectionReason || rejectionReason.trim().length < 3) return;
    const res = await fetch(`/api/v1/inventory/adjustments/${id}/reject`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ rejectionReason: rejectionReason.trim() }),
    });
    const j = await res.json();
    if (!res.ok) {
      setErr(j?.error?.message || "Reject failed");
      return;
    }
    setMsg(`Rejected ${j.data.adj_number}.`);
    await loadAdjustments();
  }

  return (
    <AppShell
      title="Inventory & Stock Ledger"
      subtitle="Stock = Opening + Purchases − Sales + Returns ± Adjustments • Never manually overwritten"
    >
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="ls-card p-4">
          <div className="text-xs text-[var(--muted)]">SKUs In Stock</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text)]">{formatNumber(totals.in_stock_skus)}</div>
        </div>
        <div className="ls-card p-4">
          <div className="text-xs text-[var(--muted)]">Total Units On Hand</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--text)]">{formatNumber(totals.total_units)}</div>
        </div>
        <div className="ls-card p-4">
          <div className="text-xs text-[var(--muted)]">Weighted Avg Valuation (INR)</div>
          <div className="mt-1 text-2xl font-semibold text-[var(--link)]">₹ {formatNumber(totals.total_valuation_inr)}</div>
        </div>
      </div>

      {msg && <div className="mb-4 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--text)]">{msg}</div>}
      {err && <div className="mb-4 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--accent-edge)]">{err}</div>}

      <div className="mb-4 flex gap-2">
        {([
          ["balances", "Current Stock & Valuation"],
          ["ledger", "Stock Movement History"],
          ["adjustments", "Opening Stock, Returns & Adjustments"],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition ${
              tab === key ? "bg-[var(--dark)] text-white" : "bg-white text-[var(--muted)] border border-[var(--card-edge)] hover:bg-[var(--bg-light)]"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === "balances" && (
        <div className="overflow-hidden ls-card">
          <div className="border-b border-[var(--card-edge)] p-4">
            <div className="relative max-w-md">
              <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search SKU or product name…" className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs" />
            </div>
          </div>
          <div className="table-scroll overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Product</th>
                  <th className="px-3 py-3 text-right">Opening</th>
                  <th className="px-3 py-3 text-right">Purchase</th>
                  <th className="px-3 py-3 text-right">Returns</th>
                  <th className="px-3 py-3 text-right">Adj</th>
                  <th className="px-4 py-3 text-right">On Hand</th>
                  <th className="px-4 py-3 text-right">Avg Cost (₹)</th>
                  <th className="px-4 py-3 text-right">Valuation (₹)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--card-edge)]">
                {balances.length === 0 ? (
                  <tr><td colSpan={9} className="px-4 py-10 text-center text-[var(--muted)]">No stock records yet.</td></tr>
                ) : (
                  balances.map((b) => (
                    <tr key={b.item_id} className="hover:bg-[var(--bg-light)]">
                      <td className="px-4 py-2.5 font-mono font-semibold text-[var(--text)]">{b.sku}</td>
                      <td className="px-4 py-2.5 text-[var(--text)]">{b.name}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-[var(--muted)]">{formatNumber(b.opening_qty)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-[var(--link)]">{formatNumber(b.purchase_qty)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-[var(--link)]">{formatNumber(b.return_qty)}</td>
                      <td className="px-3 py-2.5 text-right font-mono text-[var(--muted)]">{formatNumber(b.adj_qty)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-[var(--text)]">{formatNumber(b.qty_on_hand)}</td>
                      <td className="px-4 py-2.5 text-right font-mono text-[var(--muted)]">{Number(b.avg_cost_inr).toFixed(2)}</td>
                      <td className="px-4 py-2.5 text-right font-mono font-semibold text-[var(--link)]">{formatNumber(b.stock_value_inr)}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "ledger" && (
        <div className="overflow-hidden ls-card">
          <div className="table-scroll overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">SKU</th>
                  <th className="px-4 py-3">Movement</th>
                  <th className="px-4 py-3 text-right">Qty Delta</th>
                  <th className="px-4 py-3">Source Document</th>
                  <th className="px-4 py-3">Remarks</th>
                  <th className="px-4 py-3">By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--card-edge)]">
                {ledger.length === 0 ? (
                  <tr><td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">No stock movements recorded yet.</td></tr>
                ) : (
                  ledger.map((l) => (
                    <tr key={l.id} className="hover:bg-[var(--bg-light)]">
                      <td className="px-4 py-2.5 text-[var(--muted)]">{formatDateTime(l.movement_date)}</td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[var(--text)]">{l.sku}</td>
                      <td className="px-4 py-2.5"><StatusBadge label={l.movement_type} tone={Number(l.qty_delta) > 0 ? "emerald" : "rose"} /></td>
                      <td className={`px-4 py-2.5 text-right font-mono font-semibold ${Number(l.qty_delta) > 0 ? "text-[var(--link)]" : "text-[var(--accent)]"}`}>
                        {Number(l.qty_delta) > 0 ? `+${l.qty_delta}` : l.qty_delta}
                      </td>
                      <td className="px-4 py-2.5 font-mono text-[var(--text)]">{l.source_doc_no}</td>
                      <td className="px-4 py-2.5 text-[var(--muted)]">{l.remarks || "—"}</td>
                      <td className="px-4 py-2.5 text-[var(--muted)]">{l.created_by_name || "—"}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "adjustments" && (
        <div className="space-y-6">
          <div className="ls-card p-5">
            <h3 className="mb-3 text-sm font-semibold text-[var(--text)]">Request Opening Stock, Return, or Adjustment</h3>
            <div className="grid gap-3 sm:grid-cols-6">
              <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs">
                <option value="OPENING">Opening Stock (+)</option>
                <option value="ADJUSTMENT">Adjustment (±)</option>
                <option value="RETURN_IN">Return In (+)</option>
                <option value="RETURN_OUT">Return Out (-)</option>
              </select>
              <input type="date" value={adjDate} onChange={(e) => setAdjDate(e.target.value)} className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs" />
              <div className="relative sm:col-span-2">
                <input
                  value={selectedItem ? `${selectedItem.sku} — ${selectedItem.name}` : itemQuery}
                  onChange={(e) => { setSelectedItem(null); setItemQuery(e.target.value); }}
                  placeholder="Search SKU or product…"
                  className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs"
                />
                {itemResults.length > 0 && !selectedItem && (
                  <div className="absolute z-10 mt-1 max-h-40 w-full overflow-y-auto rounded-lg border border-[var(--card-edge)] bg-white shadow-lg">
                    {itemResults.map((it) => (
                      <button key={it.id} type="button" onClick={() => { setSelectedItem(it); setItemResults([]); }} className="block w-full px-3 py-2 text-left text-xs hover:bg-[var(--soft)]">
                        <strong className="font-mono">{it.sku}</strong> — {it.name}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <input type="number" step="0.01" value={qtyDelta} onChange={(e) => setQtyDelta(e.target.value)} placeholder="Qty (+/-)" className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 font-mono text-xs" />
              <input type="number" step="0.01" value={unitCostInr} onChange={(e) => setUnitCostInr(e.target.value)} placeholder="Unit Cost ₹" className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 font-mono text-xs" />
            </div>
            <div className="mt-3 flex gap-3">
              <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (mandatory for approval & audit log)…" className="flex-1 rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
              <button onClick={submitAdjustment} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">
                <Plus className="h-3.5 w-3.5" /> Submit for Approval
              </button>
            </div>
          </div>

          <div className="overflow-hidden ls-card">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                <tr>
                  <th className="px-4 py-3">Number</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Qty Delta</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Approval</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--card-edge)]">
                {adjustments.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[var(--muted)]">No adjustment requests yet.</td></tr>
                ) : (
                  adjustments.map((a) => (
                    <tr key={a.id} className="hover:bg-[var(--bg-light)]">
                      <td className="px-4 py-3 font-mono font-semibold">{a.adj_number}</td>
                      <td className="px-4 py-3"><StatusBadge label={a.adj_type} tone="blue" /></td>
                      <td className="px-4 py-3 text-[var(--text)]">{a.reason}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold">{a.total_qty_delta}</td>
                      <td className="px-4 py-3">
                        <StatusBadge
                          label={a.status}
                          tone={a.status === "POSTED" ? "emerald" : a.status === "REJECTED" ? "rose" : "amber"}
                        />
                      </td>
                      <td className="px-4 py-3 text-right space-x-2">
                        {a.status === "PENDING_APPROVAL" && (
                          <>
                            <button onClick={() => approveAdj(a.id)} className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:brightness-105">
                              <CheckCircle2 className="h-3 w-3" /> Approve
                            </button>
                            <button onClick={() => rejectAdj(a.id)} className="inline-flex items-center gap-1 rounded border border-[var(--soft-edge)] bg-[var(--soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)]">
                              <XCircle className="h-3 w-3" /> Reject
                            </button>
                          </>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </AppShell>
  );
}
