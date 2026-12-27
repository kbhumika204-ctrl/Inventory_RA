"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, Plus, Search, Trash2, X, XCircle } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface PI {
  id: string;
  invoice_number: string;
  vendor_invoice_no: string;
  invoice_date: string;
  vendor_name: string;
  po_number: string | null;
  currency_code: string;
  grand_total: number;
  grand_total_inr: number;
  status: string;
  line_count: number;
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

interface DraftLine {
  itemId: string;
  purchaseOrderLineId?: string | null;
  sku: string;
  name: string;
  qty: string;
  unitRate: string;
  discountAmount: string;
  gstRate: string;
}

export default function PurchaseInvoicesPage() {
  const [invoices, setInvoices] = useState<PI[]>([]);
  const [vendors, setVendors] = useState<VendorOpt[]>([]);
  const [statusFilter, setStatusFilter] = useState("all");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [vendorInvoiceNo, setVendorInvoiceNo] = useState("");
  const [vendorId, setVendorId] = useState("");
  const [purchaseOrderId, setPurchaseOrderId] = useState<string | null>(null);
  const [currencyCode, setCurrencyCode] = useState("INR");
  const [exchangeRate, setExchangeRate] = useState("1");
  const [vendorInvoiceTotal, setVendorInvoiceTotal] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [charges, setCharges] = useState<Array<{ chargeName: string; amount: string; gstRate: string }>>([]);

  const [itemQuery, setItemQuery] = useState("");
  const [itemResults, setItemResults] = useState<ItemOpt[]>([]);

  const load = useCallback(async () => {
    const sp = new URLSearchParams();
    if (statusFilter !== "all") sp.set("status", statusFilter);
    const res = await fetch(`/api/v1/purchase-invoices?${sp.toString()}`);
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) setInvoices(j.data);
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

  // Pre-fill from PO if ?poId=... is present
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    const poId = sp.get("poId");
    if (!poId) return;
    fetch(`/api/v1/purchase-orders/${poId}`)
      .then((r) => r.json())
      .then((j) => {
        if (j?.data?.po) {
          const po = j.data.po;
          setPurchaseOrderId(po.id);
          setVendorId(po.vendor_id);
          setCurrencyCode(po.currency_code);
          setExchangeRate(String(po.exchange_rate));
          setLines(
            (j.data.lines ?? [])
              .filter((l: { qty: number; received_qty: number }) => Number(l.qty) > Number(l.received_qty))
              .map((l: { id: string; item_id: string; sku_snapshot: string; name_snapshot: string; qty: number; received_qty: number; unit_rate: number; gst_rate: number }) => ({
                itemId: l.item_id,
                purchaseOrderLineId: l.id,
                sku: l.sku_snapshot,
                name: l.name_snapshot,
                qty: String(Number(l.qty) - Number(l.received_qty)),
                unitRate: String(l.unit_rate),
                discountAmount: "0",
                gstRate: String(l.gst_rate),
              }))
          );
          setDrawerOpen(true);
        }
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

  async function saveDraft() {
    setError(null);
    setMsg(null);
    const res = await fetch("/api/v1/purchase-invoices", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
      },
      body: JSON.stringify({
        invoiceDate,
        vendorInvoiceNo,
        vendorId,
        purchaseOrderId,
        currencyCode,
        exchangeRate: Number(exchangeRate || 1),
        vendorInvoiceTotal: vendorInvoiceTotal ? Number(vendorInvoiceTotal) : null,
        lines: lines.map((l) => ({
          itemId: l.itemId,
          purchaseOrderLineId: l.purchaseOrderLineId ?? null,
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
    if (!res.ok) {
      setError(j?.error?.message || "Failed to create draft invoice");
      return;
    }
    setDrawerOpen(false);
    setLines([]);
    setCharges([]);
    setVendorInvoiceNo("");
    setVendorInvoiceTotal("");
    setPurchaseOrderId(null);
    setMsg(`Draft ${j.data.invoice_number} saved. Post it to increase stock.`);
    await load();
  }

  async function postInvoice(id: string) {
    setError(null);
    setMsg(null);
    const res = await fetch(`/api/v1/purchase-invoices/${id}/post`, { method: "POST" });
    const j = await res.json();
    if (!res.ok) {
      setError(j?.error?.message || "Post failed");
      return;
    }
    setMsg(`Invoice ${j.data.invoice_number} POSTED — stock updated and invoice locked.`);
    await load();
  }

  async function cancelInvoice(id: string) {
    const reason = window.prompt("Enter cancellation reason (stock will be reversed):");
    if (!reason || reason.trim().length < 3) return;
    setError(null);
    setMsg(null);
    const res = await fetch(`/api/v1/purchase-invoices/${id}/cancel`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: reason.trim() }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j?.error?.message || "Cancellation failed");
      return;
    }
    setMsg(`Invoice ${j.data.invoice_number} cancelled and stock movements reversed.`);
    await load();
  }

  return (
    <AppShell
      title="Purchase Invoices"
      subtitle="Stock increases ONLY when posted • Posted invoices are immutable • Cancel reverses stock"
      actions={
        <button
          onClick={() => {
            setPurchaseOrderId(null);
            setError(null);
            setDrawerOpen(true);
          }}
          className="ls-btn-primary"
        >
          <Plus className="h-3.5 w-3.5" /> New Purchase Invoice
        </button>
      }
    >
      {msg && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--text)]">
          <CheckCircle2 className="h-4 w-4" />
          <span>{msg}</span>
        </div>
      )}
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--accent-edge)]">
          <AlertCircle className="h-4 w-4" />
          <span>{error}</span>
        </div>
      )}

      <div className="mb-4 flex items-center justify-between ls-card p-4">
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs">
          <option value="all">All Statuses</option>
          <option value="DRAFT">Draft</option>
          <option value="POSTED">Posted</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
        <StatusBadge label="Immutable Once Posted" tone="emerald" />
      </div>

      <div className="overflow-hidden ls-card">
        <table className="w-full text-left text-xs">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">Invoice #</th>
              <th className="px-4 py-3">Vendor Inv #</th>
              <th className="px-4 py-3">Date</th>
              <th className="px-4 py-3">Vendor</th>
              <th className="px-4 py-3">PO Ref</th>
              <th className="px-4 py-3 text-right">Total (INR)</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {invoices.length === 0 ? (
              <tr>
                <td colSpan={8} className="px-4 py-10 text-center text-[var(--muted)]">
                  No purchase invoices created yet.
                </td>
              </tr>
            ) : (
              invoices.map((pi) => (
                <tr key={pi.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--text)]">{pi.invoice_number}</td>
                  <td className="px-4 py-3 font-mono text-[var(--muted)]">{pi.vendor_invoice_no}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(pi.invoice_date)}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{pi.vendor_name}</td>
                  <td className="px-4 py-3 font-mono text-[var(--muted)]">{pi.po_number || "—"}</td>
                  <td className="px-4 py-3 text-right font-mono font-semibold">₹ {formatNumber(pi.grand_total_inr)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={pi.status}
                      tone={pi.status === "POSTED" ? "emerald" : pi.status === "CANCELLED" ? "rose" : "amber"}
                    />
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    {pi.status === "DRAFT" && (
                      <button
                        onClick={() => postInvoice(pi.id)}
                        className="inline-flex items-center gap-1 rounded-md bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:brightness-105"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Post
                      </button>
                    )}
                    {pi.status !== "CANCELLED" && (
                      <button
                        onClick={() => cancelInvoice(pi.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--soft-edge)] bg-[var(--soft)] px-2.5 py-1 text-[11px] font-semibold text-[var(--accent)] hover:bg-[var(--soft)]"
                      >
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
              <h2 className="text-base font-semibold text-[var(--text)]">
                {purchaseOrderId ? "Create Purchase Invoice (from PO)" : "Create Purchase Invoice"}
              </h2>
              <button onClick={() => setDrawerOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              <div className="grid gap-3 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor *</label>
                  <select value={vendorId} onChange={(e) => setVendorId(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs">
                    <option value="">Select vendor…</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>{v.name} ({v.code})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor Invoice No *</label>
                  <input value={vendorInvoiceNo} onChange={(e) => setVendorInvoiceNo(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Invoice Date *</label>
                  <input type="date" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Currency</label>
                  <input value={currencyCode} onChange={(e) => setCurrencyCode(e.target.value.toUpperCase())} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">INR Conversion Rate</label>
                  <input type="number" step="0.0001" value={exchangeRate} onChange={(e) => setExchangeRate(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor Printed Total (optional check)</label>
                  <input type="number" step="0.01" value={vendorInvoiceTotal} onChange={(e) => setVendorInvoiceTotal(e.target.value)} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
              </div>

              <div className="relative">
                <label className="mb-1 block text-xs font-medium text-[var(--text)]">Add Product (SKU / name)</label>
                <div className="relative">
                  <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
                  <input value={itemQuery} onChange={(e) => setItemQuery(e.target.value)} placeholder="Type SKU or product name…" className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs" />
                </div>
                {itemResults.length > 0 && (
                  <div className="absolute z-10 mt-1 max-h-48 w-full overflow-y-auto rounded-lg border border-[var(--card-edge)] bg-white shadow-lg">
                    {itemResults.map((it) => (
                      <button
                        key={it.id}
                        type="button"
                        onClick={() => {
                          setLines([...lines, { itemId: it.id, sku: it.sku, name: it.name, qty: "1", unitRate: "0", discountAmount: "0", gstRate: String(it.gst_rate ?? 0) }]);
                          setItemQuery("");
                          setItemResults([]);
                        }}
                        className="flex w-full justify-between px-3 py-2 text-left text-xs hover:bg-[var(--soft)]"
                      >
                        <span><strong className="font-mono">{it.sku}</strong> — {it.name}</span>
                        <span className="text-[var(--muted)]">GST {Number(it.gst_rate)}%</span>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-[var(--card-edge)]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[var(--bg-light)] text-[10px] uppercase text-[var(--muted)]">
                    <tr>
                      <th className="px-2 py-2">Item</th>
                      <th className="px-2 py-2">Received Qty</th>
                      <th className="px-2 py-2">Rate</th>
                      <th className="px-2 py-2">Disc</th>
                      <th className="px-2 py-2">GST%</th>
                      <th className="px-2 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--card-edge)]">
                    {lines.map((l, idx) => (
                      <tr key={idx}>
                        <td className="px-2 py-2"><div className="font-mono font-semibold">{l.sku}</div><div className="text-[10px] text-[var(--muted)]">{l.name}</div></td>
                        <td className="px-2 py-2"><input type="number" value={l.qty} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, qty: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2"><input type="number" value={l.unitRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, unitRate: e.target.value }; setLines(n); }} className="w-20 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2"><input type="number" value={l.discountAmount} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, discountAmount: e.target.value }; setLines(n); }} className="w-16 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2"><input type="number" value={l.gstRate} onChange={(e) => { const n = [...lines]; n[idx] = { ...l, gstRate: e.target.value }; setLines(n); }} className="w-14 rounded border border-[var(--card-edge)] px-1.5 py-1 font-mono text-xs" /></td>
                        <td className="px-2 py-2 text-right"><button onClick={() => setLines(lines.filter((_, i) => i !== idx))} className="text-[var(--accent)]"><Trash2 className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-[var(--text)]">Additional Charges</span>
                  <button type="button" onClick={() => setCharges([...charges, { chargeName: "", amount: "0", gstRate: "0" }])} className="text-xs font-semibold text-[var(--link)] hover:underline">+ Add Charge</button>
                </div>
                {charges.map((ch, idx) => (
                  <div key={idx} className="flex gap-2">
                    <input placeholder="Charge head" value={ch.chargeName} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, chargeName: e.target.value }; setCharges(n); }} className="flex-1 rounded border border-[var(--card-edge)] px-2.5 py-1.5 text-xs" />
                    <input type="number" placeholder="Amount" value={ch.amount} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, amount: e.target.value }; setCharges(n); }} className="w-24 rounded border border-[var(--card-edge)] px-2 py-1.5 font-mono text-xs" />
                    <input type="number" placeholder="GST%" value={ch.gstRate} onChange={(e) => { const n = [...charges]; n[idx] = { ...ch, gstRate: e.target.value }; setCharges(n); }} className="w-16 rounded border border-[var(--card-edge)] px-2 py-1.5 font-mono text-xs" />
                    <button onClick={() => setCharges(charges.filter((_, i) => i !== idx))} className="text-[var(--accent)]"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                ))}
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--card-edge)] px-6 py-4">
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg border border-[var(--card-edge)] px-4 py-2 text-xs font-medium text-[var(--text)]">Cancel</button>
              <button onClick={saveDraft} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">Save Draft Invoice</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
