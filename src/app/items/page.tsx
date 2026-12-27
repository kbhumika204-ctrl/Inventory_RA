"use client";

import { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  History,
  ImagePlus,
  Plus,
  Search,
  X,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime } from "@/lib/utils";

interface AttrOption {
  id: string;
  code: string;
  name: string;
  category_id?: string;
}

interface ItemRow {
  id: string;
  sku: string;
  legacy_code: string | null;
  name: string;
  description: string | null;
  sku_year: string;
  hsn_code: string | null;
  gst_rate: number;
  unit_of_measure: string;
  approval_status: string;
  is_active: boolean;
  version: number;
  category_id: string;
  category_name: string;
  subcategory_id: string | null;
  subcategory_name: string | null;
  gender_id: string | null;
  gender_name: string | null;
  color_id: string | null;
  color_name: string | null;
  size_id: string | null;
  size_name: string | null;
  photo_id: string | null;
  updated_at: string;
}

interface SkuHistoryRow {
  id: number;
  old_sku: string;
  new_sku: string;
  reason: string;
  changed_at: string;
  changed_by_name: string | null;
}

export default function ItemsPage() {
  const [items, setItems] = useState<ItemRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [queryMs, setQueryMs] = useState<number | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [nextCursor, setNextCursor] = useState<{ sku: string; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Filters
  const [q, setQ] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [genderId, setGenderId] = useState("");
  const [colorId, setColorId] = useState("");
  const [sizeId, setSizeId] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");

  // Attributes
  const [categories, setCategories] = useState<AttrOption[]>([]);
  const [subcategories, setSubcategories] = useState<AttrOption[]>([]);
  const [genders, setGenders] = useState<AttrOption[]>([]);
  const [colors, setColors] = useState<AttrOption[]>([]);
  const [sizes, setSizes] = useState<AttrOption[]>([]);

  // Create/Edit Drawer
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [editing, setEditing] = useState<ItemRow | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [similarItems, setSimilarItems] = useState<Array<{ id: string; sku: string; name: string; score: number }>>([]);
  const [skuHistory, setSkuHistory] = useState<SkuHistoryRow[]>([]);

  const [form, setForm] = useState({
    name: "",
    description: "",
    sku: "",
    legacyCode: "",
    skuYear: String(new Date().getFullYear()),
    categoryName: "",
    subcategoryName: "",
    genderName: "",
    colorName: "",
    sizeName: "",
    hsnCode: "",
    gstRate: "0",
    unitOfMeasure: "PCS",
    isActive: true,
  });
  const [newPhotoFile, setNewPhotoFile] = useState<File | null>(null);

  // SKU Change modal
  const [skuModalOpen, setSkuModalOpen] = useState(false);
  const [newSku, setNewSku] = useState("");
  const [skuReason, setSkuReason] = useState("");

  useEffect(() => {
    fetch("/api/v1/sku/attributes")
      .then((r) => r.json())
      .then((j) => {
        if (j?.data) {
          setCategories(j.data.categories ?? []);
          setSubcategories(j.data.subcategories ?? []);
          setGenders(j.data.genders ?? []);
          setColors(j.data.colors ?? []);
          setSizes(j.data.sizes ?? []);
        }
      })
      .catch(() => {});
  }, []);

  const loadItems = useCallback(
    async (cursor?: { sku: string; id: string } | null) => {
      setLoading(true);
      setError(null);
      try {
        const sp = new URLSearchParams();
        if (q.trim()) sp.set("q", q.trim());
        if (categoryId) sp.set("categoryId", categoryId);
        if (genderId) sp.set("genderId", genderId);
        if (colorId) sp.set("colorId", colorId);
        if (sizeId) sp.set("sizeId", sizeId);
        sp.set("status", statusFilter);
        sp.set("limit", "50");
        if (cursor) {
          sp.set("cursorSku", cursor.sku);
          sp.set("cursorId", cursor.id);
        }

        const res = await fetch(`/api/v1/items?${sp.toString()}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json?.error?.message || "Failed to load items");

        setItems((prev) => (cursor ? [...prev, ...(json.data ?? [])] : json.data ?? []));
        setHasMore(Boolean(json.meta?.hasMore));
        setNextCursor(json.meta?.nextCursor ?? null);
        setQueryMs(json.meta?.queryMs ?? null);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Failed to load items");
      } finally {
        setLoading(false);
      }
    },
    [q, categoryId, genderId, colorId, sizeId, statusFilter]
  );

  useEffect(() => {
    const t = setTimeout(() => {
      void loadItems(null);
    }, 200);
    return () => clearTimeout(t);
  }, [loadItems]);

  function openCreate() {
    setEditing(null);
    setSimilarItems([]);
    setSkuHistory([]);
    setFormError(null);
    setNewPhotoFile(null);
    setForm({
      name: "",
      description: "",
      sku: "",
      legacyCode: "",
      skuYear: String(new Date().getFullYear()),
      categoryName: "",
      subcategoryName: "",
      genderName: "",
      colorName: "",
      sizeName: "",
      hsnCode: "",
      gstRate: "0",
      unitOfMeasure: "PCS",
      isActive: true,
    });
    setDrawerOpen(true);
  }

  async function openEdit(item: ItemRow) {
    setEditing(item);
    setSimilarItems([]);
    setFormError(null);
    setNewPhotoFile(null);
    setForm({
      name: item.name,
      description: item.description ?? "",
      sku: item.sku,
      legacyCode: item.legacy_code ?? "",
      skuYear: item.sku_year,
      categoryName: item.category_name,
      subcategoryName: item.subcategory_name ?? "",
      genderName: item.gender_name ?? "",
      colorName: item.color_name ?? "",
      sizeName: item.size_name ?? "",
      hsnCode: item.hsn_code ?? "",
      gstRate: String(item.gst_rate ?? 0),
      unitOfMeasure: item.unit_of_measure ?? "PCS",
      isActive: item.is_active,
    });
    setDrawerOpen(true);

    const detailRes = await fetch(`/api/v1/items/${item.id}`);
    const detailJson = await detailRes.json();
    if (detailRes.ok && detailJson?.data?.skuHistory) {
      setSkuHistory(detailJson.data.skuHistory);
    }
  }

  async function handleSave(ignoreSimilarWarning = false) {
    setSaving(true);
    setFormError(null);
    try {
      if (editing) {
        const res = await fetch(`/api/v1/items/${editing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            version: editing.version,
            name: form.name,
            description: form.description || null,
            legacyCode: form.legacyCode || null,
            hsnCode: form.hsnCode || null,
            gstRate: Number(form.gstRate || 0),
            unitOfMeasure: form.unitOfMeasure,
            isActive: form.isActive,
          }),
        });
        const j = await res.json();
        if (!res.ok) throw new Error(j?.error?.message || "Update failed");
      } else {
        const res = await fetch("/api/v1/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: form.name,
            description: form.description || null,
            sku: form.sku || null,
            legacyCode: form.legacyCode || null,
            skuYear: form.skuYear,
            categoryName: form.categoryName.trim(),
            subcategoryName: form.subcategoryName.trim() || null,
            genderName: form.genderName.trim() || null,
            colorName: form.colorName.trim() || null,
            sizeName: form.sizeName.trim() || null,
            hsnCode: form.hsnCode || null,
            gstRate: Number(form.gstRate || 0),
            unitOfMeasure: form.unitOfMeasure,
            isActive: form.isActive,
            ignoreSimilarWarning,
          }),
        });
        const j = await res.json();
        if (res.status === 409 && j?.error?.code === "SIMILAR_ITEMS_FOUND") {
          setSimilarItems(j.error.details?.similarItems ?? []);
          setFormError("Similar items detected below. Review them or click 'Create Anyway'.");
          return;
        }
        if (!res.ok) throw new Error(j?.error?.message || "Create failed");

        // Automatically upload selected product image saved as images/<SKU>.<ext>
        if (newPhotoFile && j?.data?.id) {
          const fd = new FormData();
          fd.append("file", newPhotoFile);
          await fetch(`/api/v1/items/${j.data.id}/photos`, { method: "POST", body: fd });
        }
      }

      setDrawerOpen(false);
      await loadItems(null);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Save failed");
    } finally {
      setSaving(false);
    }
  }

  async function handlePhotoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    if (!editing || !e.target.files?.[0]) return;
    const fd = new FormData();
    fd.append("file", e.target.files[0]);
    const res = await fetch(`/api/v1/items/${editing.id}/photos`, {
      method: "POST",
      body: fd,
    });
    const j = await res.json();
    if (!res.ok) {
      setFormError(j?.error?.message || "Photo upload failed");
      return;
    }
    await loadItems(null);
  }

  async function handleSkuChange() {
    if (!editing) return;
    setFormError(null);
    const res = await fetch(`/api/v1/items/${editing.id}/change-sku`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ newSku, reason: skuReason }),
    });
    const j = await res.json();
    if (!res.ok) {
      setFormError(j?.error?.message || "SKU change failed");
      return;
    }
    setSkuModalOpen(false);
    setDrawerOpen(false);
    await loadItems(null);
  }

  return (
    <AppShell
      title="Item Master"
      subtitle="Indexed catalog supporting 100,000+ SKUs • Permanent internal UUID • Keyset pagination"
      actions={
        <button
          onClick={openCreate}
          className="ls-btn-primary"
        >
          <Plus className="h-3.5 w-3.5" />
          New Product
        </button>
      }
    >
      {/* Search & Multi-Facet Filter Bar */}
      <div className="mb-4 ls-card p-4 shadow-xs">
        <div className="grid gap-3 md:grid-cols-12">
          <div className="relative md:col-span-4">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--muted)]" />
            <input
              type="text"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search SKU, product name, legacy code, HSN…"
              className="w-full rounded-lg border border-[var(--card-edge)] py-2 pl-9 pr-3 text-xs outline-none focus:border-[var(--soft-edge)] focus:ring-2 focus:ring-[var(--soft)]"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--soft-edge)] md:col-span-2"
          >
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.code})
              </option>
            ))}
          </select>

          <select
            value={genderId}
            onChange={(e) => setGenderId(e.target.value)}
            className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--soft-edge)] md:col-span-2"
          >
            <option value="">All Genders</option>
            {genders.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>

          <select
            value={colorId}
            onChange={(e) => setColorId(e.target.value)}
            className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--soft-edge)] md:col-span-1"
          >
            <option value="">Colour</option>
            {colors.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>

          <select
            value={sizeId}
            onChange={(e) => setSizeId(e.target.value)}
            className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--soft-edge)] md:col-span-1"
          >
            <option value="">Size</option>
            {sizes.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-[var(--card-edge)] px-2.5 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--soft-edge)] md:col-span-2"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active Only</option>
            <option value="inactive">Inactive Only</option>
          </select>
        </div>

        <div className="mt-3 flex items-center justify-between text-[11px] text-[var(--muted)]">
          <span>Showing {items.length} loaded rows (50 per keyset page)</span>
          {queryMs !== null && (
            <span className="font-mono text-[var(--link)]">DB query: {queryMs} ms</span>
          )}
        </div>
      </div>

      {error && (
        <div className="mb-4 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-3 text-xs text-[var(--accent-edge)]">
          {error}
        </div>
      )}

      {/* High-Density Enterprise Data Table */}
      <div className="overflow-hidden ls-card">
        <div className="table-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--card-edge)] bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3">Photo</th>
                <th className="px-4 py-3">SKU</th>
                <th className="px-4 py-3">Product Name</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3">Variant</th>
                <th className="px-4 py-3">HSN / GST</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--card-edge)]">
              {items.length === 0 && !loading ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-[var(--muted)]">
                    No products found. Add attribute codes in <strong>SKU Engine</strong> first, then create or bulk-import items.
                  </td>
                </tr>
              ) : (
                items.map((item) => (
                  <tr key={item.id} className="hover:bg-[var(--bg-light)]">
                    <td className="px-4 py-2.5">
                      {item.photo_id ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={`/api/v1/photos/${item.photo_id}`}
                          alt={item.sku}
                          className="h-9 w-9 rounded-md border border-[var(--card-edge)] object-cover"
                        />
                      ) : (
                        <div className="flex h-9 w-9 items-center justify-center rounded-md border border-dashed border-[var(--card-edge)] bg-[var(--bg-light)] text-[10px] text-[var(--muted)]">
                          —
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[var(--text)]">
                      {item.sku}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="font-medium text-[var(--text)]">{item.name}</div>
                      {item.legacy_code && (
                        <div className="text-[10px] text-[var(--muted)]">Old: {item.legacy_code}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--muted)]">
                      <div>{item.category_name}</div>
                      {item.subcategory_name && (
                        <div className="text-[10px] text-[var(--muted)]">{item.subcategory_name}</div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-[var(--muted)]">
                      {[item.gender_name, item.color_name, item.size_name].filter(Boolean).join(" • ") || "—"}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[var(--text)]">
                      {item.hsn_code || "—"} / {Number(item.gst_rate)}%
                    </td>
                    <td className="px-4 py-2.5">
                      <StatusBadge
                        label={item.is_active ? "Active" : "Inactive"}
                        tone={item.is_active ? "emerald" : "slate"}
                      />
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button
                        onClick={() => openEdit(item)}
                        className="inline-flex items-center gap-1 rounded-md border border-[var(--card-edge)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--bg)]"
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

        {hasMore && (
          <div className="border-t border-[var(--card-edge)] p-3 text-center">
            <button
              disabled={loading}
              onClick={() => loadItems(nextCursor)}
              className="rounded-lg border border-[var(--card-edge)] bg-white px-4 py-1.5 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg-light)]"
            >
              {loading ? "Loading…" : "Load next 50 items"}
            </button>
          </div>
        )}
      </div>

      {/* Create / Edit Slide-Over Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="fixed inset-0 bg-[#1d2438]/40" onClick={() => setDrawerOpen(false)} />
          <div className="relative flex h-full w-full max-w-xl flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-[var(--card-edge)] px-6 py-4">
              <div>
                <h2 className="text-base font-semibold text-[var(--text)]">
                  {editing ? `Edit Item — ${editing.sku}` : "Create Product"}
                </h2>
                {editing && (
                  <p className="font-mono text-[10px] text-[var(--muted)]">Permanent ID: {editing.id}</p>
                )}
              </div>
              <button onClick={() => setDrawerOpen(false)} className="text-[var(--muted)] hover:text-[var(--text)]">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-4">
              {formError && (
                <div className="flex items-start gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] p-3 text-xs text-[var(--text)]">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              {similarItems.length > 0 && (
                <div className="rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] p-3 text-xs">
                  <div className="mb-2 font-semibold text-[var(--text)]">Similar Existing Products:</div>
                  <ul className="space-y-1">
                    {similarItems.map((s) => (
                      <li key={s.id} className="flex justify-between font-mono text-[11px] text-[var(--text)]">
                        <span>{s.sku} — {s.name}</span>
                        <span className="text-[var(--accent-edge)]">{Math.round(Number(s.score) * 100)}% match</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Product Name *</label>
                  <input
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Description</label>
                  <textarea
                    rows={2}
                    value={form.description}
                    onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>

                {!editing && (
                  <>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                        Manual SKU (leave blank to auto-generate)
                      </label>
                      <input
                        value={form.sku}
                        onChange={(e) => setForm({ ...form, sku: e.target.value.toUpperCase() })}
                        placeholder="Auto-generated via SKU Engine"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Year *</label>
                      <input
                        value={form.skuYear}
                        onChange={(e) => setForm({ ...form, skuYear: e.target.value })}
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Category / Patch *</label>
                      <input
                        list="cat-list"
                        value={form.categoryName}
                        onChange={(e) => setForm({ ...form, categoryName: e.target.value })}
                        placeholder="Type e.g. Patches, Stickers…"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                      <datalist id="cat-list">
                        {categories.map((c) => <option key={c.id} value={c.name} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Subcategory</label>
                      <input
                        list="subcat-list"
                        value={form.subcategoryName}
                        onChange={(e) => setForm({ ...form, subcategoryName: e.target.value })}
                        placeholder="Optional"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                      <datalist id="subcat-list">
                        {subcategories.map((s) => <option key={s.id} value={s.name} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Gender</label>
                      <input
                        list="gender-list"
                        value={form.genderName}
                        onChange={(e) => setForm({ ...form, genderName: e.target.value })}
                        placeholder="e.g. Mens, Kids (blank → 00)"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                      <datalist id="gender-list">
                        {genders.map((g) => <option key={g.id} value={g.name} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Colour</label>
                      <input
                        list="color-list"
                        value={form.colorName}
                        onChange={(e) => setForm({ ...form, colorName: e.target.value })}
                        placeholder="e.g. Red, Blue (blank → 00)"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                      <datalist id="color-list">
                        {colors.map((c) => <option key={c.id} value={c.name} />)}
                      </datalist>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">Size</label>
                      <input
                        list="size-list"
                        value={form.sizeName}
                        onChange={(e) => setForm({ ...form, sizeName: e.target.value })}
                        placeholder="e.g. Small, M, L (blank → 00)"
                        className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                      />
                      <datalist id="size-list">
                        {sizes.map((s) => <option key={s.id} value={s.name} />)}
                      </datalist>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="mb-1 block text-xs font-medium text-[var(--text)]">
                        Product Image (auto-saved in <code>images/&lt;SKU&gt;</code>)
                      </label>
                      <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-[var(--card-edge)] bg-[var(--bg-light)] px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg)]">
                        <ImagePlus className="h-4 w-4 text-[var(--accent)]" />
                        <span>{newPhotoFile ? newPhotoFile.name : "Choose image (JPG / PNG / WebP)"}</span>
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          className="hidden"
                          onChange={(e) => setNewPhotoFile(e.target.files?.[0] ?? null)}
                        />
                      </label>
                    </div>
                  </>
                )}

                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">HSN Code</label>
                  <input
                    value={form.hsnCode}
                    onChange={(e) => setForm({ ...form, hsnCode: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">GST Rate (%)</label>
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={form.gstRate}
                    onChange={(e) => setForm({ ...form, gstRate: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Legacy / Old Code</label>
                  <input
                    value={form.legacyCode}
                    onChange={(e) => setForm({ ...form, legacyCode: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--text)]">Unit</label>
                  <input
                    value={form.unitOfMeasure}
                    onChange={(e) => setForm({ ...form, unitOfMeasure: e.target.value })}
                    className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                  />
                </div>
              </div>

              <label className="flex items-center gap-2 text-xs font-medium text-[var(--text)]">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm({ ...form, isActive: e.target.checked })}
                  className="h-4 w-4 rounded border-[var(--card-edge)] text-[var(--link)]"
                />
                Active product (available for future transactions)
              </label>

              {editing && (
                <div className="space-y-3 border-t border-[var(--card-edge)] pt-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[var(--card-edge)] bg-white px-3 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg-light)]">
                      <ImagePlus className="h-4 w-4 text-[var(--accent)]" />
                      Upload Product Photo
                      <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={handlePhotoUpload} />
                    </label>
                    <button
                      onClick={() => {
                        setNewSku(editing.sku);
                        setSkuReason("");
                        setSkuModalOpen(true);
                      }}
                      className="ls-btn-sm"
                    >
                      <History className="h-4 w-4" /> Change SKU (Tracked)
                    </button>
                  </div>

                  {skuHistory.length > 0 && (
                    <div className="rounded-lg border border-[var(--card-edge)] bg-[var(--bg-light)] p-3">
                      <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        SKU Change History
                      </div>
                      <ul className="space-y-1 text-[11px] text-[var(--text)]">
                        {skuHistory.map((h) => (
                          <li key={h.id}>
                            <span className="font-mono font-semibold">{h.old_sku}</span> →{" "}
                            <span className="font-mono font-semibold text-[var(--link)]">{h.new_sku}</span>{" "}
                            ({h.reason}) • {formatDateTime(h.changed_at)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-[var(--card-edge)] px-6 py-4">
              <button
                onClick={() => setDrawerOpen(false)}
                className="rounded-lg border border-[var(--card-edge)] px-4 py-2 text-xs font-medium text-[var(--text)] hover:bg-[var(--bg-light)]"
              >
                Cancel
              </button>
              {similarItems.length > 0 && !editing && (
                <button
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105"
                >
                  Create Anyway
                </button>
              )}
              <button
                disabled={saving}
                onClick={() => handleSave(false)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105 disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                {saving ? "Saving…" : editing ? "Save Changes" : "Create Product"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SKU Change Modal */}
      {skuModalOpen && editing && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#1d2438]/40 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h3 className="text-sm font-semibold text-[var(--text)]">Change SKU Without Breaking History</h3>
            <p className="mt-1 text-xs text-[var(--muted)]">
              Internal product ID <code className="font-mono">{editing.id.slice(0, 8)}…</code> remains permanent; the old SKU is saved in <code>sku_history</code>.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text)]">New SKU</label>
                <input
                  value={newSku}
                  onChange={(e) => setNewSku(e.target.value.toUpperCase())}
                  className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs outline-none focus:border-[var(--soft-edge)]"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-[var(--text)]">Reason *</label>
                <input
                  value={skuReason}
                  onChange={(e) => setSkuReason(e.target.value)}
                  placeholder="Why is this SKU being updated?"
                  className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                onClick={() => setSkuModalOpen(false)}
                className="rounded-lg border border-[var(--card-edge)] px-3 py-1.5 text-xs font-medium text-[var(--text)]"
              >
                Cancel
              </button>
              <button
                onClick={handleSkuChange}
                className="rounded-lg bg-[var(--accent)] px-3.5 py-1.5 text-xs font-semibold text-white hover:brightness-105"
              >
                Confirm SKU Change
              </button>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
