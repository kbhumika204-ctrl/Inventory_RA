"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Plus, Save } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";

interface Segment {
  key: "year" | "category" | "gender" | "color" | "size" | "series";
  label: string;
  length: number;
  padChar: string;
  required: boolean;
}

interface AttrRow {
  id: string;
  code: string;
  name: string;
  category_id?: string;
  category_name?: string;
}

type AttrTab = "category" | "subcategory" | "gender" | "color" | "size";

export default function SkuEnginePage() {
  const [name, setName] = useState("Proposed PRD Pattern (Pending Client Confirmation)");
  const [description, setDescription] = useState("");
  const [separator, setSeparator] = useState("");
  const [seriesStyle, setSeriesStyle] = useState<"NUMERIC" | "ALPHANUMERIC">("ALPHANUMERIC");
  const [seriesScope, setSeriesScope] = useState<"GLOBAL" | "BY_COMBINATION" | "BY_YEAR">("GLOBAL");
  const [seriesLength, setSeriesLength] = useState(5);
  const [isConfirmed, setIsConfirmed] = useState(false);
  const [segments, setSegments] = useState<Segment[]>([]);
  const [sample, setSample] = useState<string>("");
  const [counters, setCounters] = useState<Array<{ scope_key: string; last_value: number }>>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const [tab, setTab] = useState<AttrTab>("category");
  const [attrs, setAttrs] = useState<{
    categories: AttrRow[];
    subcategories: AttrRow[];
    genders: AttrRow[];
    colors: AttrRow[];
    sizes: AttrRow[];
  }>({ categories: [], subcategories: [], genders: [], colors: [], sizes: [] });

  const [newCode, setNewCode] = useState("");
  const [newName, setNewName] = useState("");
  const [parentCatId, setParentCatId] = useState("");

  async function loadAll() {
    const [cfgRes, attrRes] = await Promise.all([
      fetch("/api/v1/sku/config"),
      fetch("/api/v1/sku/attributes"),
    ]);
    const cfgJson = await cfgRes.json();
    const attrJson = await attrRes.json();

    if (cfgRes.ok && cfgJson?.data?.config) {
      const c = cfgJson.data.config;
      setName(c.name);
      setDescription(c.description ?? "");
      setSeparator(c.separator ?? "");
      setSeriesStyle(c.series_style);
      setSeriesScope(c.series_scope);
      setSeriesLength(c.series_length);
      setIsConfirmed(Boolean(c.is_confirmed));
      setSegments(c.segments ?? []);
      setSample(cfgJson.data.sample?.preview ?? "");
      setCounters(cfgJson.data.counters ?? []);
    }
    if (attrRes.ok && attrJson?.data) {
      setAttrs(attrJson.data);
      if (!parentCatId && attrJson.data.categories?.[0]?.id) {
        setParentCatId(attrJson.data.categories[0].id);
      }
    }
  }

  useEffect(() => {
    void loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveConfig() {
    setMsg(null);
    setErr(null);
    const res = await fetch("/api/v1/sku/config", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        description,
        separator,
        seriesStyle,
        seriesScope,
        seriesLength: Number(seriesLength),
        isConfirmed,
        segments,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setErr(j?.error?.message || "Failed to save SKU config.");
      return;
    }
    setMsg("SKU configuration saved and audited.");
    await loadAll();
  }

  async function addAttribute() {
    setMsg(null);
    setErr(null);
    const res = await fetch("/api/v1/sku/attributes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        type: tab,
        code: newCode,
        name: newName,
        categoryId: tab === "subcategory" ? parentCatId : undefined,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setErr(j?.error?.message || "Failed to add attribute code.");
      return;
    }
    setNewCode("");
    setNewName("");
    setMsg(`Added ${tab} code '${j.data.code}' (${j.data.name}).`);
    await loadAll();
  }

  const activeList =
    tab === "category"
      ? attrs.categories
      : tab === "subcategory"
      ? attrs.subcategories
      : tab === "gender"
      ? attrs.genders
      : tab === "color"
      ? attrs.colors
      : attrs.sizes;

  return (
    <AppShell
      title="Configurable SKU Generation Engine"
      subtitle="Proposed structure: Year + Patch + Gender + Colour + Size + Series • No hardcoded client codes"
      actions={
        <StatusBadge
          label={isConfirmed ? "Client Confirmed" : "Draft — Pending Client Sign-Off"}
          tone={isConfirmed ? "emerald" : "amber"}
        />
      }
    >
      {msg && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-[var(--text)]">
          <CheckCircle2 className="h-4 w-4" />
          <span>{msg}</span>
        </div>
      )}
      {err && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-2.5 text-xs text-rose-900">
          <AlertTriangle className="h-4 w-4" />
          <span>{err}</span>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Pattern Builder */}
        <section className="ls-card p-5 lg:col-span-7">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[var(--text)]">Pattern Configuration</h2>
            <div className="rounded-md bg-[var(--dark)] px-3 py-1 font-mono text-xs font-semibold text-[var(--soft)]">
              Preview: {sample || "—"}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--text)]">Configuration Name</label>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs outline-none focus:border-[var(--soft-edge)]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text)]">Series Style</label>
              <select
                value={seriesStyle}
                onChange={(e) => setSeriesStyle(e.target.value as "NUMERIC" | "ALPHANUMERIC")}
                className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs"
              >
                <option value="ALPHANUMERIC">Alphanumeric (A0001…Z9999)</option>
                <option value="NUMERIC">Numeric (00001…99999)</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text)]">Series Counter Scope</label>
              <select
                value={seriesScope}
                onChange={(e) => setSeriesScope(e.target.value as "GLOBAL" | "BY_COMBINATION" | "BY_YEAR")}
                className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs"
              >
                <option value="GLOBAL">Global running number</option>
                <option value="BY_YEAR">Restart per year</option>
                <option value="BY_COMBINATION">Restart per attribute combination</option>
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text)]">Series Length</label>
              <input
                type="number"
                min={3}
                max={10}
                value={seriesLength}
                onChange={(e) => setSeriesLength(Number(e.target.value))}
                className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--text)]">Separator (optional)</label>
              <input
                maxLength={2}
                value={separator}
                onChange={(e) => setSeparator(e.target.value)}
                placeholder="None or -"
                className="w-full rounded-lg border border-[var(--card-edge)] px-3 py-2 font-mono text-xs"
              />
            </div>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--card-edge)]">
            <table className="w-full text-left text-xs">
              <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                <tr>
                  <th className="px-3 py-2">Segment</th>
                  <th className="px-3 py-2">Length</th>
                  <th className="px-3 py-2">Pad</th>
                  <th className="px-3 py-2">Required</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--card-edge)]">
                {segments.map((seg, i) => (
                  <tr key={seg.key}>
                    <td className="px-3 py-2 font-medium text-[var(--text)]">{seg.label}</td>
                    <td className="px-3 py-2">
                      <input
                        type="number"
                        min={1}
                        max={10}
                        value={seg.length}
                        onChange={(e) => {
                          const next = [...segments];
                          next[i] = { ...seg, length: Number(e.target.value) };
                          setSegments(next);
                        }}
                        className="w-16 rounded border border-[var(--card-edge)] px-2 py-1 font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        maxLength={1}
                        value={seg.padChar}
                        onChange={(e) => {
                          const next = [...segments];
                          next[i] = { ...seg, padChar: e.target.value || "0" };
                          setSegments(next);
                        }}
                        className="w-12 rounded border border-[var(--card-edge)] px-2 py-1 font-mono text-xs"
                      />
                    </td>
                    <td className="px-3 py-2">
                      <input
                        type="checkbox"
                        checked={seg.required}
                        onChange={(e) => {
                          const next = [...segments];
                          next[i] = { ...seg, required: e.target.checked };
                          setSegments(next);
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <label className="mt-4 flex items-center gap-2 text-xs font-medium text-[var(--text)]">
            <input
              type="checkbox"
              checked={isConfirmed}
              onChange={(e) => setIsConfirmed(e.target.checked)}
            />
            Mark this SKU pattern as formally confirmed by the client
          </label>

          <div className="mt-4 flex justify-end">
            <button
              onClick={saveConfig}
              className="inline-flex items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105"
            >
              <Save className="h-3.5 w-3.5" /> Save SKU Configuration
            </button>
          </div>
        </section>

        {/* Attribute Code Manager */}
        <section className="ls-card p-5 lg:col-span-5">
          <h2 className="mb-3 text-sm font-semibold text-[var(--text)]">Attribute Code Lists</h2>

          <div className="mb-4 flex flex-wrap gap-1.5">
            {(["category", "subcategory", "gender", "color", "size"] as AttrTab[]).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-medium capitalize transition ${
                  tab === t
                    ? "bg-[var(--dark)] text-white"
                    : "bg-[var(--bg)] text-[var(--muted)] hover:bg-slate-200"
                }`}
              >
                {t}
              </button>
            ))}
          </div>

          <div className="mb-4 grid gap-2 rounded-lg border border-[var(--card-edge)] bg-[var(--bg-light)] p-3">
            {tab === "subcategory" && (
              <select
                value={parentCatId}
                onChange={(e) => setParentCatId(e.target.value)}
                className="rounded border border-[var(--card-edge)] bg-white px-2.5 py-1.5 text-xs"
              >
                <option value="">Select parent category…</option>
                {attrs.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            )}
            <div className="flex gap-2">
              <input
                value={newCode}
                onChange={(e) => setNewCode(e.target.value.toUpperCase())}
                placeholder="Code"
                className="w-24 rounded border border-[var(--card-edge)] bg-white px-2.5 py-1.5 font-mono text-xs"
              />
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Display Name"
                className="flex-1 rounded border border-[var(--card-edge)] bg-white px-2.5 py-1.5 text-xs"
              />
              <button
                onClick={addAttribute}
                className="inline-flex items-center gap-1 rounded bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white hover:brightness-105"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
          </div>

          <div className="max-h-72 overflow-y-auto rounded-lg border border-[var(--card-edge)]">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
                <tr>
                  <th className="px-3 py-2">Code</th>
                  <th className="px-3 py-2">Name</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--card-edge)]">
                {activeList.length === 0 ? (
                  <tr>
                    <td colSpan={2} className="px-3 py-6 text-center text-[var(--muted)]">
                      No {tab} codes added yet. Enter client-confirmed codes above.
                    </td>
                  </tr>
                ) : (
                  activeList.map((row) => (
                    <tr key={row.id}>
                      <td className="px-3 py-2 font-mono font-semibold text-[var(--text)]">{row.code}</td>
                      <td className="px-3 py-2 text-[var(--text)]">
                        {row.name}
                        {row.category_name && (
                          <span className="ml-2 text-[10px] text-[var(--muted)]">({row.category_name})</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {counters.length > 0 && (
            <div className="mt-4 rounded-lg border border-[var(--card-edge)] bg-[var(--bg-light)] p-3 text-[11px]">
              <div className="mb-1 font-semibold uppercase tracking-wide text-[var(--muted)]">Active Counters</div>
              {counters.map((c) => (
                <div key={c.scope_key} className="flex justify-between font-mono text-[var(--text)]">
                  <span>{c.scope_key}</span>
                  <span>{c.last_value}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
