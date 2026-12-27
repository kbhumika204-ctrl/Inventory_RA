"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Download, Play, UploadCloud } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface ImportBatch {
  id: string;
  file_name: string;
  detected_headers: string[];
  status: string;
  total_rows: number;
  processed_rows: number;
  inserted_rows: number;
  duplicate_rows: number;
  error_rows: number;
  error_summary: string | null;
  created_at: string;
}

const TARGET_FIELDS = [
  { key: "name", label: "Product Name *" },
  { key: "sku", label: "SKU / Item Code" },
  { key: "category", label: "Category *" },
  { key: "subcategory", label: "Subcategory" },
  { key: "gender", label: "Gender" },
  { key: "color", label: "Colour" },
  { key: "size", label: "Size" },
  { key: "skuYear", label: "Year" },
  { key: "hsnCode", label: "HSN Code" },
  { key: "gstRate", label: "GST Rate (%)" },
  { key: "legacyCode", label: "Legacy / Old Code" },
  { key: "description", label: "Description" },
  { key: "unitOfMeasure", label: "Unit" },
] as const;

export default function ImportsPage() {
  const [batches, setBatches] = useState<ImportBatch[]>([]);
  const [activeBatch, setActiveBatch] = useState<ImportBatch | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [autoCreateAttributes, setAutoCreateAttributes] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadBatches = useCallback(async () => {
    const res = await fetch("/api/v1/imports");
    const j = await res.json();
    if (res.ok && Array.isArray(j.data)) {
      setBatches(j.data);
    }
  }, []);

  useEffect(() => {
    void loadBatches();
    const timer = setInterval(() => {
      void loadBatches();
    }, 3000);
    return () => clearInterval(timer);
  }, [loadBatches]);

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/v1/imports", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j?.error?.message || "Upload failed");

      const batch: ImportBatch = j.data;
      setActiveBatch(batch);

      // Auto-guess column mapping by normalized header text
      const guess: Record<string, string> = {};
      for (const h of batch.detected_headers) {
        const lower = h.toLowerCase();
        if (!guess.name && (lower.includes("product") || lower.includes("item name") || lower === "name")) guess.name = h;
        if (!guess.sku && lower.includes("sku")) guess.sku = h;
        if (!guess.category && lower.includes("category")) guess.category = h;
        if (!guess.gender && lower.includes("gender")) guess.gender = h;
        if (!guess.color && (lower.includes("color") || lower.includes("colour"))) guess.color = h;
        if (!guess.size && lower.includes("size")) guess.size = h;
        if (!guess.skuYear && lower.includes("year")) guess.skuYear = h;
        if (!guess.hsnCode && lower.includes("hsn")) guess.hsnCode = h;
        if (!guess.gstRate && lower.includes("gst")) guess.gstRate = h;
        if (!guess.description && lower.includes("desc")) guess.description = h;
        if (!guess.unitOfMeasure && lower.includes("unit")) guess.unitOfMeasure = h;
      }
      setMapping(guess);
      await loadBatches();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function queueImport() {
    if (!activeBatch) return;
    setError(null);
    const res = await fetch(`/api/v1/imports/${activeBatch.id}/start`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        columnMapping: mapping,
        autoCreateAttributes,
      }),
    });
    const j = await res.json();
    if (!res.ok) {
      setError(j?.error?.message || "Could not start import");
      return;
    }
    setActiveBatch(null);
    await loadBatches();
  }

  return (
    <AppShell
      title="Bulk Excel Import (100,000+ Products)"
      subtitle="Streaming .xlsx ingestion • Column mapping • Duplicate SKU blocking • Background worker"
    >
      {error && (
        <div className="mb-4 flex items-center gap-2 rounded-lg border border-[var(--soft-edge)] bg-[var(--soft)] px-4 py-3 text-xs text-[var(--accent-edge)]">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {/* Upload Box */}
      <div className="mb-6 rounded-xl border border-dashed border-[var(--card-edge)] bg-white p-6 text-center shadow-xs">
        <UploadCloud className="mx-auto h-9 w-9 text-[var(--accent)]" />
        <h2 className="mt-2 text-sm font-semibold text-[var(--text)]">Upload Excel Workbook (.xlsx)</h2>
        <p className="mt-1 text-xs text-[var(--muted)]">
          Only the header row is read on upload; rows are processed by <code>npm run worker:import</code> in 500-row PostgreSQL batches.
        </p>
        <label className="mt-4 inline-flex cursor-pointer items-center gap-2 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105">
          {uploading ? "Reading headers…" : "Select .xlsx File"}
          <input type="file" accept=".xlsx" className="hidden" onChange={handleUpload} disabled={uploading} />
        </label>
      </div>

      {/* Column Mapping Step */}
      {activeBatch && (
        <div className="mb-6 rounded-xl border border-[var(--soft-edge)] bg-[var(--soft)] p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-[var(--text)]">
                Map Columns for <span className="font-mono">{activeBatch.file_name}</span>
              </h3>
              <p className="text-xs text-[var(--muted)]">
                Detected {activeBatch.detected_headers.length} columns. Map required fields (*) before queuing.
              </p>
            </div>
            <button
              onClick={queueImport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:brightness-105"
            >
              <Play className="h-3.5 w-3.5" /> Queue Background Import
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {TARGET_FIELDS.map((f) => (
              <div key={f.key}>
                <label className="mb-1 block text-[11px] font-medium text-[var(--text)]">{f.label}</label>
                <select
                  value={mapping[f.key] ?? ""}
                  onChange={(e) => setMapping({ ...mapping, [f.key]: e.target.value })}
                  className="w-full rounded-md border border-[var(--card-edge)] bg-white px-2.5 py-1.5 text-xs"
                >
                  <option value="">— Skip / Auto —</option>
                  {activeBatch.detected_headers.map((h) => (
                    <option key={h} value={h}>
                      {h}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </div>

          <label className="mt-4 flex items-center gap-2 text-xs font-medium text-[var(--text)]">
            <input
              type="checkbox"
              checked={autoCreateAttributes}
              onChange={(e) => setAutoCreateAttributes(e.target.checked)}
            />
            Auto-create missing category, gender, colour, and size codes during import
          </label>
        </div>
      )}

      {/* Import History & Progress */}
      <div className="overflow-hidden ls-card">
        <div className="border-b border-[var(--card-edge)] px-5 py-3.5">
          <h2 className="text-sm font-semibold text-[var(--text)]">Import Batches (Live Progress)</h2>
        </div>
        <div className="table-scroll overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
              <tr>
                <th className="px-4 py-3">File</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Processed</th>
                <th className="px-4 py-3 text-right">Inserted</th>
                <th className="px-4 py-3 text-right">Duplicates</th>
                <th className="px-4 py-3 text-right">Errors</th>
                <th className="px-4 py-3">Created</th>
                <th className="px-4 py-3 text-right">Report</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--card-edge)]">
              {batches.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-[var(--muted)]">
                    No import batches uploaded yet.
                  </td>
                </tr>
              ) : (
                batches.map((b) => (
                  <tr key={b.id} className="hover:bg-[var(--bg-light)]">
                    <td className="px-4 py-3 font-medium text-[var(--text)]">{b.file_name}</td>
                    <td className="px-4 py-3">
                      <StatusBadge
                        label={b.status}
                        tone={
                          b.status === "COMPLETED"
                            ? "emerald"
                            : b.status === "FAILED"
                            ? "rose"
                            : b.status === "PROCESSING" || b.status === "QUEUED"
                            ? "blue"
                            : "amber"
                        }
                      />
                    </td>
                    <td className="px-4 py-3 text-right font-mono">{formatNumber(b.processed_rows)}</td>
                    <td className="px-4 py-3 text-right font-mono text-[var(--link)] font-semibold">
                      {formatNumber(b.inserted_rows)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[var(--link)]">
                      {formatNumber(b.duplicate_rows)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-[var(--accent)]">
                      {formatNumber(b.error_rows)}
                    </td>
                    <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(b.created_at)}</td>
                    <td className="px-4 py-3 text-right">
                      {b.duplicate_rows > 0 || b.error_rows > 0 ? (
                        <a
                          href={`/api/v1/imports/${b.id}/errors`}
                          className="inline-flex items-center gap-1 rounded-md border border-[var(--card-edge)] px-2.5 py-1 text-[11px] font-medium text-[var(--text)] hover:bg-[var(--bg)]"
                        >
                          <Download className="h-3 w-3" /> Errors CSV
                        </a>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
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
