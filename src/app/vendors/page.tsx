"use client";

import { useCallback, useEffect, useState } from "react";
import { Edit3, Plus, Search, Shield, X } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";

interface Vendor {
  id: string;
  code: string;
  name: string;
  contact_person: string | null;
  phone: string | null;
  email: string | null;
  gstin: string | null;
  pan: string | null;
  address_line1: string | null;
  address_line2: string | null;
  city: string | null;
  state: string | null;
  pincode: string | null;
  country: string;
  bank_details: string | null;
  notes: string | null;
  is_active: boolean;
  version: number;
}

const EMPTY_FORM = {
  code: "",
  name: "",
  contactPerson: "",
  phone: "",
  email: "",
  gstin: "",
  pan: "",
  addressLine1: "",
  addressLine2: "",
  city: "",
  state: "",
  pincode: "",
  country: "India",
  bankDetails: "",
  notes: "",
  isActive: true,
};

export default function VendorsPage() {
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [q, setQ] = useState("");
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<Vendor | null>(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const sp = new URLSearchParams();
    if (q.trim()) sp.set("q", q.trim());
    const res = await fetch(`/api/v1/vendors?${sp.toString()}`);
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) setVendors(j.data);
  }, [q]);

  useEffect(() => {
    const t = setTimeout(() => void load(), 200);
    return () => clearTimeout(t);
  }, [load]);

  function openNew() {
    setEditing(null);
    setForm(EMPTY_FORM);
    setError(null);
    setDrawerOpen(true);
  }

  function openEdit(v: Vendor) {
    setEditing(v);
    setError(null);
    setForm({
      code: v.code,
      name: v.name,
      contactPerson: v.contact_person ?? "",
      phone: v.phone ?? "",
      email: v.email ?? "",
      gstin: v.gstin ?? "",
      pan: v.pan ?? "",
      addressLine1: v.address_line1 ?? "",
      addressLine2: v.address_line2 ?? "",
      city: v.city ?? "",
      state: v.state ?? "",
      pincode: v.pincode ?? "",
      country: v.country ?? "India",
      bankDetails: v.bank_details ?? "",
      notes: v.notes ?? "",
      isActive: v.is_active,
    });
    setDrawerOpen(true);
  }

  async function save() {
    setError(null);
    const url = editing ? `/api/v1/vendors/${editing.id}` : "/api/v1/vendors";
    const method = editing ? "PATCH" : "POST";
    const res = await fetch(url, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(editing ? { ...form, version: editing.version } : form),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j?.error?.message || "Save failed");
      return;
    }
    setDrawerOpen(false);
    await load();
  }

  return (
    <AppShell
      title="Vendor Master"
      subtitle="Supplier contacts, GSTIN, addresses • Bank details stay strictly local (excluded from cloud sync)"
      actions={
        <button
          onClick={openNew}
          className="ls-btn-primary"
        >
          <Plus className="h-3.5 w-3.5" /> New Vendor
        </button>
      }
    >
      <div className="mb-4 ls-card p-4">
        <div className="relative max-w-md">
          <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search vendor code, name, GSTIN, phone…"
            className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--soft-edge)]"
          />
        </div>
      </div>

      <div className="overflow-hidden ls-card">
        <div className="table-scroll">
          <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">Code</th>
              <th className="px-4 py-3">Vendor Name</th>
              <th className="px-4 py-3">Contact</th>
              <th className="px-4 py-3">GSTIN</th>
              <th className="px-4 py-3">City / State</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {vendors.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[var(--muted)]">
                  No vendors added yet.
                </td>
              </tr>
            ) : (
              vendors.map((v) => (
                <tr key={v.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 font-mono font-semibold text-[var(--text)]">{v.code}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{v.name}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">
                    <div>{v.contact_person || "—"}</div>
                    <div className="text-[10px] text-[var(--muted)]">{v.phone || v.email || ""}</div>
                  </td>
                  <td className="px-4 py-3 font-mono text-[var(--text)]">{v.gstin || "—"}</td>
                  <td className="px-4 py-3 text-[var(--muted)]">
                    {[v.city, v.state].filter(Boolean).join(", ") || "—"}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge label={v.is_active ? "Active" : "Inactive"} tone={v.is_active ? "emerald" : "slate"} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => openEdit(v)}
                      className="inline-flex items-center gap-1 rounded-md border border-[var(--card-edge)] px-2.5 py-1 text-[11px] hover:bg-[var(--bg)]"
                    >
                      <Edit3 className="h-3 w-3" /> Edit
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#1d2438]/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--card-edge)] px-6 py-4">
              <h2 className="text-base font-semibold text-[var(--text)]">
                {editing ? `Edit Vendor — ${editing.code}` : "New Vendor"}
              </h2>
              <button onClick={() => setDrawerOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)]">
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-3">
              {error && (
                <div className="rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] p-3 text-xs text-[var(--accent-edge)]">{error}</div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor Code *</label>
                  <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">GSTIN</label>
                  <input value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Vendor Name *</label>
                  <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Contact Person</label>
                  <input value={form.contactPerson} onChange={(e) => setForm({ ...form, contactPerson: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-[var(--text)]">Contact No.</label>
                  <input
                    type="tel"
                    inputMode="numeric"
                    maxLength={10}
                    pattern="[0-9]*"
                    placeholder="Up to 10 digits"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value.replace(/\D/g, "").slice(0, 10) })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3.5 py-2.5 text-sm"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Email</label>
                  <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Address Line 1</label>
                  <input value={form.addressLine1} onChange={(e) => setForm({ ...form, addressLine1: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">City</label>
                  <input value={form.city} onChange={(e) => setForm({ ...form, city: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">State</label>
                  <input value={form.state} onChange={(e) => setForm({ ...form, state: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Pincode</label>
                  <input value={form.pincode} onChange={(e) => setForm({ ...form, pincode: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Country</label>
                  <input value={form.country} onChange={(e) => setForm({ ...form, country: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 flex items-center gap-1.5 text-xs font-medium text-[var(--text)]">
                    <Shield className="h-3.5 w-3.5 text-[var(--accent)]" /> Bank Details (Local Only)
                  </label>
                  <textarea rows={2} value={form.bankDetails} onChange={(e) => setForm({ ...form, bankDetails: e.target.value })} className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
                Active vendor
              </label>
            </div>
            <div className="flex justify-end gap-2 border-t border-[var(--card-edge)] px-6 py-4">
              <button onClick={() => setDrawerOpen(false)} className="rounded-lg border border-[var(--card-edge)] px-4 py-2 text-xs font-medium text-[var(--text)]">Cancel</button>
              <button onClick={save} className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">Save Vendor</button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
