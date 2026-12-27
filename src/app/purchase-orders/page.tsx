"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Plus, Search, Trash2, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface PO {
  id: string;
  po_number: string;
  po_date: string;
  vendor_name: string;
  currency_code: string;
  exchange_rate: number;
  grand_total: number;
  grand_total_inr: number;
  status: string;
  line_count: number;
  created_at: string;
}

interface VendorOpt {
  id: string;
  code: string;
  name: string;
}

interface ItemOpt {
  id: string;
  sku: string;
  name: string;
  gst_rate: number;
  hsn_code: string | null;
}

interface LineDraft {
  itemId: string;
  sku: string;
  name: string;
  qty: string;
  unitRate: string;
  discountAmount: string;
  gstRate: string;
}

export default function PurchaseOrdersPage() {
  const [orders, setOrders] = useState<PO[]>([]);
  const [vendors, setVendors] = useState<VendorOpt[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [poDate, setPoDate] = useState(new Date().toISOString().slice(0, 10));
  const [vendorId, setVendorId] = useState("");
  const [currencyCode, setCurrencyCode] = useState("INR");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [remarks, setRemarks] = useState("");
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [charges, setCharges] = useState<Array<{ chargeName: string; amount: string; gstRate: string }>>([]);

  // Product search picker
  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<ItemOpt[]>([]);

  const load = useCallback(async () => {
    const sp = new URLSearchParams();
    if (statusFilter !== "all") sp.set("status", statusFilter);
    const res = await fetch(`/api/v1/purchase-orders?${sp.toString()}`);
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) setOrders(j.data);
  }, [statusFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    fetch("/api/v1/vendors?status=active")
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.data)) setVendors(j.data);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!itemQuery.trim()) {
      setItemResults([]);
      return;
    }
    const t = setTimeout(() => {
      fetch(`/api/v1/items?q=${encodeURIComponent(itemQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((j) => {
          if (Array.isArray(j.data)) setItemResults(j.data);
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [itemQuery]);

  function addItemLine(item: ItemOpt) {
    setLines((prev) => [
      ...prev,
      {
        itemId: item.id,
        sku: item.sku,
        name: item.name,
        qty: "1",
        unitRate: "0",
        discountAmount: "0",
        gstRate: String(item.gst_rate ?? 0),
      },
    ]);
    setItemQuery("");
    setItemResults([]);
  }

  const previewTotals = useMemo(() => {
    let subtotal = 0;
    let discount = 0;
    let gst = 0;
    for (const l of lines) {
      const gross = Number(l.qty || 0) * Number(l.unitRate || 0);
      const disc = Number(l.discountAmount || 0);
      const taxable = Math.max(0, gross - disc);
      const tax = (taxable * Number(l.gstRate || 0)) / 100;
      subtotal += gross;
      discount += disc;
      gst += tax;
    }
    let chSum = 0;
    for (const c of charges) {
      const amt = Number(c.amount || 0);
      chSum += amt;
      gst += (amt * Number(c.gstRate || 0)) / 100;
    }
    const grand = Math.max(0, subtotal - discount + chSum + gst);
    const inr = grand * Number(exchangeRate || 1);
    return { subtotal, discount, chSum, gst, grand, inr };
  }, [lines, charges, exchangeRate]);

  async function savePo() {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/v1/purchase-orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          poDate,
          vendorId,
          currencyCode,
          exchangeRate: Number(exchangeRate || 1),
          remarks: remarks || null,
          lines: lines.map((l) => ({
            itemId: l.itemId,
            qty: Number(l.qty),
            unitRate: Number(l.unitRate),
            discountAmount: Number(l.discountAmount || 0),
            gstRate: Number(l.gstRate || 0),
          })),
          charges: charges
            .filter((c) => c.chargeName.trim())
            .map((c) => ({
              chargeName: c.chargeName.trim(),
              amount: Number(c.amount || 0),
              gstRate: Number(c.gstRate || 0),
            })),
        }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error?.message || "Failed to create Purchase Order");
      setDrawerOpen(false);
      setLines([]);
      setCharges([]);
      setRemarks("");
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AppShell
      title="Purchase Orders"
      subtitle="Phase 2 — Orders record what was ordered and NEVER increase stock"
      actions={
        <button
          onClick={() => {
            setError(null);
            setDrawerOpen(true);
          }}
          className="ls-btn-primary"
        >
          <Plus className="h-3.5 w-3.5" /> New Purchase Order
        </button>
      }
    >
      <div className="mb-4 flex items-center justify-between gap-3 ls-card p-4">
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs"
        >
          <option value="all">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="PARTIAL">Partial</option>
          <option value="CLOSED">Closed</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <StatusBadge label="POs Do Not Affect Stock" tone="blue" />
      </div>

      <div className="overflow-hidden ls-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">PO Number</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Vendor</th>
              <th className="px-4 py-3 text-right">Lines</th>
              <th className="px-4 py-3 text-right">Total</th>
              <th className="px-4 py-3 text-right">Total (INR)</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {orders.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-[var(--muted)]">
                  No purchase orders created yet.
                </td>
              </tr>
            ) : (
              orders.map((po) => (
                <tr key={po.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--text)]">{po.po_number}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(po.po_date)}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{po.vendor_name}</td>
                  <td className="px-4 py-3 text-right font-mono">{po.line_count}</td>
                  <td className="px-4 py-3 text-right font-mono">
                    {po.currency_code} {formatNumber(po.grand_total)}
                  </td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">
                    ₹ {formatNumber(po.grand_total_inr)}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={po.status}
                      tone={
                        po.status === "CLOSED"
                          ? "emerald"
                          : po.status === "PARTIAL"
                          ? "amber"
                          : po.status === "CANCELLED"
                          ? "rose"
                          : "blue"
                      }
                    />
                  </td>
                  <td className="px-4 py-3 text-right">
                    {(po.status === "OPEN" || po.status === "PARTIAL") && (
                      <Link
                        href={`/purchase-invoices?poId=${po.id}`}
                        className="text-xs font-semibold text-[var(--link)] hover:underline"
                      >
                        Create Invoice →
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
              <h2 className="text-base font-semibold text-[var(--text)]">Create Purchase Order</h2>
              <button onClick={() => setDrawerOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {error && (
                <div className="flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] p-3 text-xs text-[var(--accent-edge)]">
                  <AlertCircle className="h-4 w-4 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-4">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor *</label>
                  <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs">
                    <option value="">Select vendor…</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.code})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">PO Date *</label>
                  <input type="date" value={poDate} onChange={(e) => setPoDate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text)]">Currency</label>
                    <input value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())} className="w-full rounded-lg border border-[var(--card-edge)] px-2 py-2 font-mono text-xs" />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-[var(--text)]">FX → INR</label>
                    <input type="number" step="0.0001" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-2 py-2 font-mono text-xs" />
                  </div>
                </div>
              </div>

              {/* Search Product Picker */}
              <div className="relative">
                <label className="mb-1 block text-xs font-medium text-[var(--text)]">Add Product (search SKU or name)</label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
                  <input
                    value={itemQuery}
                    onChange={(e) => setItemQuery(e.target.value)}
                    placeholder="Type SKU or product name…"
                    className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>
                {itemResults.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--card-edge)] bg-white shadow-lg">
                    {itemResults.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => addItemLine(it)}
                        className="flex w-full items-center justify-between px-3 py-2 text-left text-xs hover:bg-[var(--soft)]"
                      >
                        <span>
                          <span className="font-mono font-semibold text-[var(--text)]">{it.sku}</span> — {it.name}
                        </span>
                        <span className="text-[11px] text-[var(--muted)]">GST {Number(it.gst_rate)}%</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {/* Lines */}
              <div className="overflow-x-auto rounded-lg border border-[var(--card-edge)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-light)] text-[10px] uppercase text-[var(--muted)]">
                    <tr>
                      <th className="px-2 py-2">Item</th>
                      <th className="px-2 py-2">Qty</th>
                      <th className="px-2 py-2">Rate</th>
                      <th className="px-2 py-2">Disc</th>
                      <th className="px-2 py-2">GST%</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--card-edge)]">
                    {lines.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-3 py-4 text-center text-[var(--muted)]">
                          Search and add products above.
                        </td>
                      </tr>
                    ) : (
                      lines.map((l, idx) => (
                        <tr key={idx}>
                          <td className="px-2 py-2">
                            <div className="font-mono font-semibold">{l.sku}</div>
                            <div className="text-[10px] text-[var(--muted)]">{l.name}</div>
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min="0.01" step="0.01" value={l.qty} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, qty: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min="0" step="0.01" value={l.unitRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, unitRate: e.target.value }; setLines(n); }} className="w-20 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min="0" step="0.01" value={l.discountAmount} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, discountAmount: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" min="0" max="100" step="0.01" value={l.gstRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, gstRate: e.target.value }; setLines(n); }} className="w-14 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" />
                          </td>
                          <td className="px-2 py-2 text-right">
                            <button onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-[var(--accent)] hover:text-[var(--accent)]">
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Other Charges */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text)]">Other Charges</span>
                  <button
                    type="button"
                    onClick={() => setCharges([...charges, { chargeName: "", amount: "0", gstRate: "0" }])}
                    className="text-xs font-semibold text-[var(--link)] hover:underline"
                  >
                    + Add Charge
                  </button>
                </div>
                {charges.map((ch, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input placeholder="Charge head (e.g. Freight)" value={ch.chargeName} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, chargeName: e.target.value }; setCharges(n); }} className="flex-1 rounded border border-[var(--card-edge)] px-2.5 py-1.5 text-xs" />
                    <input type="number" placeholder="Amount" value={ch.amount} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, amount: e.target.value }; setCharges(n); }} className="w-24 rounded border border-[var(--card-edge)] px-2 py-1.5 font-mono text-xs" />
                    <input type="number" placeholder="GST%" value={ch.gstRate} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, gstRate: e.target.value }; setCharges(n); }} className="w-16 rounded border border-[var(--card-edge)] px-2 py-1.5 font-mono text-xs" />
                    <button onClick={() => setCharges(charges.filter((_, i) => i !== idx))} className="text-[var(--accent)]"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
              </div>

              <div className="rounded-lg border border-[var(--card-edge)] bg-[var(--bg-light)] p-3 text-xs">
                <div className="flex justify-between"><span>Subtotal:</span><span className="font-mono">{currencyCode} {previewTotals.subtotal.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Discount:</span><span className="font-mono">- {previewTotals.discount.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>Other Charges:</span><span className="font-mono">{previewTotals.chSum.toFixed(2)}</span></div>
                <div className="flex justify-between"><span>GST:</span><span className="font-mono">{previewTotals.gst.toFixed(2)}</span></div>
                <div className="mt-1 flex justify-between border-t border-[var(--card-edge)] pt-1 font-semibold text-[var(--text)]">
                  <span>Grand Total:</span>
                  <span className="font-mono">{currencyCode} {previewTotals.grand.toFixed(2)} (₹ {previewTotals.inr.toFixed(2)})</span>
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 border-t border-[var(--card-edge)] px-6 py-4">
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg border border-[var(--card-edge)] px-4 py-2 text-xs font-medium text-[var(--text)]">Cancel</button>
              <button disabled={saving} onClick={savePo} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-60">
                {saving ? "Saving…" : "Save Purchase Order"}
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
