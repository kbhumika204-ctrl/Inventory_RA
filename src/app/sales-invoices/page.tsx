"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FileDown, Plus, Search, Trash2, X, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface SI {
  id: string;
  invoice_number: string;
  invoice_date: string;
  customer_name: string;
  so_number: string | null;
  is_interstate: boolean;
  taxable_total: number;
  gst_total: number;
  grand_total: number;
  status: string;
}

interface CustomerOpt { id: string; code: string; name: string; state: string | null; }
interface ItemOpt { id: string; sku: string; name: string; gst_rate: number; available_stock: number; }
interface DraftLine {
  itemId: string;
  salesOrderLineId?: string | null;
  sku: string;
  name: string;
  qty: string;
  unitRate: string;
  discountAmount: string;
  gstRate: number;
  availableStock: number;
}

export default function SalesInvoicesPage() {
  const [invoices, setInvoices] = useState<SI[]>([]);
  const [customers, setCustomers] = useState<CustomerOpt[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [customerId, setCustomerId] = useState("");
  const [salesOrderId, setSalesOrderId] = useState<string | null>(null);
  const [placeOfSupply, setPlaceOfSupply] = useState("");
  const [isInterstate, setIsInterstate] = useState(false);
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<ItemOpt[]>([]);

  const load = useCallback(async () => {
    const res = await fetch("/api/v1/sales-invoices");
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) setInvoices(j.data);
  }, []);

  useEffect(() => {
    void load();
    fetch("/api/v1/customers?status=active")
      .then((r) => r.json())
      .then((j) => { if (Array.isArray(j.data)) setCustomers(j.data); })
      .catch(() => {});
  }, [load]);

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const soId = sp.get("soId");
    if (!soId) return;
    fetch(`/api/v1/sales-orders/${soId}`)
      .then((r) => r.json())
      .then((j) => {
        if (j?.data?.so) {
          const so = j.data.so;
          setSalesOrderId(so.id);
          setCustomerId(so.customer_id);
          setPlaceOfSupply(so.place_of_supply ?? "");
          setIsInterstate(Boolean(so.is_interstate));
          setLines(
            (j.data.lines ?? [])
              .filter((l: { qty: number; invoiced_qty: number }) => Number(l.qty) > Number(l.invoiced_qty))
              .map((l: { id: string; item_id: string; sku_snapshot: string; name_snapshot: string; qty: number; invoiced_qty: number; unit_rate: number; gst_rate: number; available_stock: number }) => ({
                itemId: l.item_id,
                salesOrderLineId: l.id,
                sku: l.sku_snapshot,
                name: l.name_snapshot,
                qty: String(Number(l.qty) - Number(l.invoiced_qty)),
                unitRate: String(l.unit_rate),
                discountAmount: "0",
                gstRate: Number(l.gst_rate ?? 0),
                availableStock: Number(l.available_stock ?? 0),
              }))
          );
          setDrawerOpen(true);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!itemQuery.trim()) { setItemResults([]); return; }
    const t = setTimeout(() => {
      fetch(`/api/v1/inventory/balances?q=${encodeURIComponent(itemQuery.trim())}&limit=10`)
        .then((r) => r.json())
        .then((j) => {
          if (Array.isArray(j.data)) {
            setItemResults(
              j.data.map((r: { item_id: string; sku: string; name: string; gst_rate: number; qty_on_hand: number }) => ({
                id: r.item_id, sku: r.sku, name: r.name,
                gst_rate: Number(r.gst_rate ?? 0), available_stock: Number(r.qty_on_hand ?? 0),
              }))
            );
          }
        })
        .catch(() => {});
    }, 200);
    return () => clearTimeout(t);
  }, [itemQuery]);

  async function saveDraft() {
    setError(null); setMsg(null);
    const res = await fetch("/api/v1/sales-invoices", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({
        invoiceDate, customerId, salesOrderId,
        placeOfSupply: placeOfSupply || null, isInterstate,
        lines: lines.map((l) => ({
          itemId: l.itemId, salesOrderLineId: l.salesOrderLineId ?? null,
          qty: Number(l.qty), unitRate: Number(l.unitRate), discountAmount: Number(l.discountAmount || 0),
        })),
      }),
    });
    const j = await res.json();
    if (!res.ok) { setError(j?.error?.message || "Failed to save draft invoice"); return; }
    setDrawerOpen(false); setLines([]); setSalesOrderId(null);
    setMsg(`Draft ${j.data.invoice_number} saved. Post it to deduct stock.`);
    await load();
  }

  async function postInvoice(id: string) {
    setError(null); setMsg(null);
    const res = await fetch(`/api/v1/sales-invoices/${id}/post`, { method: "POST" });
    const j = await res.json();
    if (!res.ok) {
      const shortage = j?.error?.details?.shortages;
      if (Array.isArray(shortage) && shortage.length > 0) {
        setError(`Insufficient stock: ${shortage.map((s: { sku: string; required: number; available: number }) => `${s.sku} (need ${s.required}, avail ${s.available})`).join(", ")}`);
      } else {
        setError(j?.error?.message || "Post failed");
      }
      return;
    }
    setMsg(`Invoice ${j.data.invoice_number} POSTED — stock deducted and invoice locked.`);
    await load();
  }

  async function cancelInvoice(id: string) {
    const reason = window.prompt("Cancellation reason (stock will be restored):");
    if (!reason || reason.trim().length < 3) return;
    setError(null); setMsg(null);
    const res = await fetch(`/api/v1/sales-invoices/${id}/cancel`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    const j = await res.json();
    if (!res.ok) { setError(j?.error?.message || "Cancel failed"); return; }
    setMsg(`Invoice ${j.data.invoice_number} cancelled and stock restored.`);
    await load();
  }

  return (
    <AppShell
      title="Sales Invoices & PDF Generation"
      subtitle="Stock deducts ONLY on posting • GST auto-retrieved from item master • Pending CA verification"
      actions={
        <button onClick={() => { setSalesOrderId(null); setError(null); setDrawerOpen(true); }} className="ls-btn-primary">
          <Plus className="h-3.5 w-3.5" /> New Sales Invoice
        </button>
      }
    >
      {msg && <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--text)]"><CheckCircle2 className="h-4 w-4" />{msg}</div>}
      {error && <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--accent-edge)]"><AlertCircle className="h-4 w-4" />{error}</div>}

      <div className="overflow-hidden ls-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">Invoice #</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Customer</th>
              <th className="px-4 py-3">Tax</th>
              <th className="px-4 py-3 text-right">Taxable</th>
              <th className="px-4 py-3 text-right">GST</th>
              <th className="px-4 py-3 text-right">Grand Total</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {invoices.length === 0 ? (
              <tr><td colSpan={9} className="px-4 py-10 text-center text-[var(--muted)]">No sales invoices yet.</td></tr>
            ) : (
              invoices.map((si) => (
                <tr key={si.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--text)]">{si.invoice_number}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(si.invoice_date)}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{si.customer_name}</td>
                  <td className="px-4 py-3"><StatusBadge label={si.is_interstate ? "IGST" : "CGST+SGST"} tone="slate" /></td>
                  <td className="px-4 py-3 text-right font-mono">{formatNumber(si.taxable_total)}</td>
                  <td className="px-4 py-3 text-right font-mono">{formatNumber(si.gst_total)}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">₹ {formatNumber(si.grand_total)}</td>
                  <td className="px-4 py-3"><StatusBadge label={si.status} tone={si.status === "POSTED" ? "emerald" : si.status === "CANCELLED" ? "rose" : "amber"} /></td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <a href={`/api/v1/sales-invoices/${si.id}/pdf`} className="inline-flex items-center gap-1 rounded-md border border-[var(--card-edge)] px-2 py-1 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--bg)]">
                      <FileDown className="h-3 w-3" /> PDF
                    </a>
                    {si.status === "DRAFT" && (
                      <button onClick={() => postInvoice(si.id)} className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold text-white hover:brightness-105">
                        <CheckCircle2 className="h-3 w-3" /> Post
                      </button>
                    )}
                    {si.status !== "CANCELLED" && (
                      <button onClick={() => cancelInvoice(si.id)} className="inline-flex items-center gap-1 rounded-md border border-[var(--soft-edge)] bg-[var(--soft)] px-2 py-1 text-[11px] font-semibold text-[var(--accent)]">
                        <XCircle className="h-3 w-3" /> Cancel
                      </button>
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
              <h2 className="text-base font-semibold text-[var(--text)]">Create Sales Invoice (Draft)</h2>
              <button onClick={() => setDrawerOpen(false)}><X className="h-5 w-5 text-[var(--muted)]" /></button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Customer *</label>
                  <select value={customerId} onChange={(e) => {
                    const id = e.target.value; setCustomerId(id);
                    const c = customers.find((x) => x.id === id);
                    if (c?.state) setPlaceOfSupply(c.state);
                  }} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs">
                    <option value="">Select customer…</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Invoice Date *</label>
                  <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Place of Supply</label>
                  <input value={placeOfSupply} onChange={(e) => setPlaceOfSupply(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <input type="checkbox" checked={isInterstate} onChange={(e) => setIsInterstate(e.target.checked)} />
                Inter-state supply (IGST instead of CGST + SGST)
              </label>
              <div className="relative">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
                <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder="Search product SKU or name…" className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs" />
                {itemResults.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--card-edge)] bg-white shadow-lg">
                    {itemResults.map((it) => (
                      <button key={it.id} type="button" onClick={() => {
                        setLines([...lines, { itemId: it.id, sku: it.sku, name: it.name, qty: "1", unitRate: "0", discountAmount: "0", gstRate: it.gst_rate, availableStock: it.available_stock }]);
                        setItemQuery(""); setItemResults([]);
                      }} className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-[var(--soft)]">
                        <span><strong className="font-mono">{it.sku}</strong> — {it.name}</span>
                        <span className="text-[var(--link)] font-semibold">Stock: {it.available_stock}</span>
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
                      <th className="px-2 py-2 text-right">Stock</th>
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
              <button onClick={saveDraft} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">Save Draft Invoice</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
