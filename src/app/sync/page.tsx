"use client";

import { useEffect, useState } from "react";
import { RefreshCw, ShieldCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface SyncRun {
  id: string;
  trigger_type: string;
  status: string;
  batches_sent: number;
  records_sent: number;
  error_summary: string | null;
  started_at: string;
  finished_at: string | null;
}

export default function SyncStatusPage() {
  const [lastSync, setLastSync] = useState<{ syncedAt: string | null; status: string } | null>(null);
  const [runs, setRuns] = useState<SyncRun[]>([]);
  const [cloudConfigured, setCloudConfigured] = useState(false);

  useEffect(() => {
    fetch("/api/v1/sync/status")
      .then((r) => r.json())
      .then((j) => {
        if (j?.data) {
          setLastSync(j.data.lastSync);
          setRuns(j.data.runs ?? []);
          setCloudConfigured(Boolean(j.data.cloudConfigured));
        }
      })
      .catch(() => {});
  }, []);

  return (
    <AppShell
      title="Daily Cloud Sync Monitor"
      subtitle="Office PostgreSQL → Encrypted One-Way HTTPS (HMAC-SHA256) → Cloud Reporting DB"
      actions={
        <StatusBadge
          label={cloudConfigured ? "Cloud Endpoint Configured" : "Awaiting CLOUD_SYNC_URL"}
          tone={cloudConfigured ? "emerald" : "amber"}
        />
      }
    >
      <div className="mb-5 grid gap-4 sm:grid-cols-3">
        <div className="ls-card p-5">
          <div className="text-xs text-[var(--muted)]">Last Verified Sync</div>
          <div className="mt-1.5 text-sm font-semibold text-[var(--text)]">
            {lastSync?.syncedAt ? formatDateTime(lastSync.syncedAt) : "Never synced"}
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted)]">Status: {lastSync?.status ?? "NEVER"}</div>
        </div>
        <div className="ls-card p-5">
          <div className="text-xs text-[var(--muted)]">Security Mode</div>
          <div className="mt-1.5 flex items-center gap-1.5 text-sm font-semibold text-[var(--link)]">
            <ShieldCheck className="h-4 w-4" /> Outbound HTTPS + HMAC-SHA256
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted)]">Vendor bank details excluded</div>
        </div>
        <div className="ls-card p-5">
          <div className="text-xs text-[var(--muted)]">Run Command</div>
          <div className="mt-1.5 flex items-center gap-1.5 font-mono text-xs font-semibold text-[var(--text)]">
            <RefreshCw className="h-3.5 w-3.5 text-[var(--accent)]" /> npm run worker:sync
          </div>
          <div className="mt-1 text-[11px] text-[var(--muted)]">Schedule daily via Task Scheduler / cron</div>
        </div>
      </div>

      <div className="overflow-hidden ls-card">
        <div className="border-b border-[var(--card-edge)] px-5 py-3.5 text-sm font-semibold text-[var(--text)]">
          Synchronization Run History
        </div>
        <div className="table-scroll">
          <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-[var(--bg-light)] text-[11px] uppercase text-[var(--muted)]">
            <tr>
              <th className="px-4 py-3">Started</th>
              <th className="px-4 py-3">Trigger</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Batches</th>
              <th className="px-4 py-3 text-right">Records</th>
              <th className="px-4 py-3">Error / Notes</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--card-edge)]">
            {runs.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-10 text-center text-[var(--muted)]">No synchronization runs logged yet.</td></tr>
            ) : (
              runs.map((r) => (
                <tr key={r.id}>
                  <td className="px-4 py-2.5 text-[var(--muted)]">{formatDateTime(r.started_at)}</td>
                  <td className="px-4 py-2.5">{r.trigger_type}</td>
                  <td className="px-4 py-2.5">
                    <StatusBadge
                      label={r.status}
                      tone={r.status === "SUCCEEDED" ? "emerald" : r.status === "FAILED" || r.status === "RECON_FAILED" ? "rose" : "blue"}
                    />
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatNumber(r.batches_sent)}</td>
                  <td className="px-4 py-2.5 text-right font-mono">{formatNumber(r.records_sent)}</td>
                  <td className="px-4 py-2.5 text-[var(--accent)]">{r.error_summary || "—"}</td>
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
