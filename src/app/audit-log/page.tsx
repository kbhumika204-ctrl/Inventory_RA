"use client";

import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime } from "@/lib/utils";

interface AuditRow {
  id: number;
  occurred_at: string;
  user_email: string | null;
  action: string;
  entity_type: string;
  entity_id: string;
  old_values: unknown;
  new_values: unknown;
  ip_address: string | null;
}

export default function AuditLogPage() {
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [entityType, setEntityType] = useState("");
  const [selected, setSelected] = useState<AuditRow | null>(null);

  useEffect(() => {
    const sp = new URLSearchParams();
    if (entityType) sp.set("entityType", entityType);
    fetch(`/api/v1/audit-log?${sp.toString()}`)
      .then((r) => r.json())
      .then((j) => {
        if (Array.isArray(j.data)) setRows(j.data);
      })
      .catch(() => {});
  }, [entityType]);

  return (
    <AppShell
      title="Immutable Audit Log"
      subtitle="Append-only PostgreSQL change trail protected by database trigger"
      actions={
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[var(--soft-edge)] bg-[var(--soft)] px-3 py-1 text-[11px] font-semibold text-[var(--accent-edge)]">
          <ShieldCheck className="h-3.5 w-3.5" /> Append-Only Enforced
        </div>
      }
    >
      <div className="mb-4 flex items-center gap-3 ls-card p-4">
        <select
          value={entityType}
          onChange={(e) => setEntityType(e.target.value)}
          className="rounded-lg border border-[var(--card-edge)] px-3 py-2 text-xs"
        >
          <option value="">All Entities</option>
          <option value="ITEM">Items</option>
          <option value="VENDOR">Vendors</option>
          <option value="CUSTOMER">Customers</option>
          <option value="SKU_CONFIG">SKU Config</option>
          <option value="IMPORT_BATCH">Bulk Imports</option>
          <option value="SESSION">Sessions</option>
        </select>
      </div>

      <div className="overflow-hidden ls-card">
        <div className="table-scroll">
          <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase tracking-wider text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">IP</th>
              <th className="px-4 py-3 text-right">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-10 text-center text-[var(--muted)]">
                  No audit entries recorded yet.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.id} className="hover:bg-[var(--bg-light)]">
                  <td className="px-4 py-3 text-[var(--muted)]">{formatDateTime(r.occurred_at)}</td>
                  <td className="px-4 py-3 font-medium text-[var(--text)]">{r.user_email || "system"}</td>
                  <td className="px-4 py-3">
                    <StatusBadge
                      label={r.action}
                      tone={r.action.includes("SKU") ? "amber" : r.action.includes("CREATE") ? "emerald" : "blue"}
                    />
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[var(--muted)]">
                    {r.entity_type} • {r.entity_id.slice(0, 8)}…
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-[var(--muted)]">{r.ip_address || "—"}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      onClick={() => setSelected(r)}
                      className="text-xs font-medium text-[var(--link)] hover:underline"
                    >
                      Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
        </div>
      </div>

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1d2438]/40 p-4">
          <div className="w-full max-w-2xl rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-[var(--text)]">
                Audit Entry #{selected.id} — {selected.action}
              </h3>
              <button onClick={() => setSelected(null)} className="text-xs font-medium text-[var(--muted)] hover:text-[var(--text)]">
                Close
              </button>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase text-[var(--muted)]">Before</div>
                <pre className="max-h-72 overflow-auto rounded-lg bg-[var(--dark)] p-3 text-[11px] text-[var(--on-dark)]">
                  {JSON.stringify(selected.old_values ?? null, null, 2)}
                </pre>
              </div>
              <div>
                <div className="mb-1 text-[11px] font-semibold uppercase text-[var(--muted)]">After</div>
                <pre className="max-h-72 overflow-auto rounded-lg bg-[var(--dark)] p-3 text-[11px] text-[var(--soft)]">
                  {JSON.stringify(selected.new_values ?? null, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </AppShell>
  );
}
