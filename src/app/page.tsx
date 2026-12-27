"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUp,
  Boxes,
  Building2,
  FileBarChart2,
  FileSpreadsheet,
  Receipt,
  ShoppingCart,
  UploadCloud,
  Users,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { StatusBadge } from "@/components/StatusBadge";
import { formatDateTime, formatNumber } from "@/lib/utils";

interface SummaryData {
  items: {
    total_items: number;
    active_items: number;
    inactive_items: number;
    pending_approval: number;
  };
  totalVendors: number;
  totalCustomers: number;
  recentImports: Array<{
    id: string;
    file_name: string;
    status: string;
    inserted_rows: number;
    duplicate_rows: number;
    error_rows: number;
    created_at: string;
  }>;
}

export default function OverviewPage() {
  const [summary, setSummary] = useState<SummaryData | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetch("/api/v1/summary")
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j?.error?.message || "Failed to load summary");
        setSummary(j.data);
      })
      .catch((e) => setError(e.message));
  }, []);

  const kpis = [
    {
      label: "Vendors",
      value: summary ? formatNumber(summary.totalVendors) : "—",
      linkText: "Manage vendors",
      href: "/vendors",
      icon: Building2,
    },
    {
      label: "Customers",
      value: summary ? formatNumber(summary.totalCustomers) : "—",
      linkText: "Manage customers",
      href: "/customers",
      icon: Users,
    },
  ];

  const highlights = [
    summary
      ? `${formatNumber(summary.items.active_items)} active SKUs tracked live`
      : "Live SKU tracking enabled",
    "100% transaction-backed stock ledger accuracy",
    "GST-ready Purchase & Sales invoicing with PDF output",
    "Background Excel import & one-way cloud reporting sync",
  ];

  const workflows = [
    {
      step: "01",
      title: "Master Management",
      tag: "CATALOG & PARTIES",
      desc: "Create items with auto-generated SKUs, HSN/GST details, product photos, vendors, and customers.",
      href: "/items",
      cta: "Open Masters",
      icon: Boxes,
      bg: "#e4eeed",
    },
    {
      step: "02",
      title: "Purchase Inward",
      tag: "ORDERS & RECEIVING",
      desc: "Raise Purchase Orders, record partial receipts, and post Purchase Invoices to increase stock safely.",
      href: "/purchase-invoices",
      cta: "Open Purchase",
      icon: ShoppingCart,
      bg: "#f5e4e8",
    },
    {
      step: "03",
      title: "Sales & GST Billing",
      tag: "ORDERS & INVOICING",
      desc: "Manage Sales Orders, compute CGST/SGST/IGST automatically, post invoices, and generate PDFs.",
      href: "/sales-invoices",
      cta: "Open Sales",
      icon: Receipt,
      bg: "#e5eaf2",
    },
    {
      step: "04",
      title: "Inventory & Reports",
      tag: "LEDGER & EXPORTS",
      desc: "Inspect real-time stock balances, ledger history, approvals, Excel/PDF exports, and GST summaries.",
      href: "/reports",
      cta: "View Reports",
      icon: FileBarChart2,
      bg: "#e6f0ea",
    },
  ];

  return (
    <AppShell title="Overview" hideHeader fullBleed>
      {/* BAND 1: Compact Navy-to-Coral Overview Strip */}
      <section className="mx-auto max-w-[1400px] px-5 pt-5 sm:px-8">
        {error && (
          <div
            className="mb-4 flex items-center gap-3 rounded-xl border px-4 py-2.5 text-[13.5px] font-bold"
            style={{ background: "rgba(255,245,244,0.96)", color: "var(--accent-edge)", borderColor: "#f3c1bd" }}
          >
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        <div className="ls-banner px-6 py-5 sm:px-7 sm:py-5">
          <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0">
              <div className="ls-eyebrow mb-1.5">
                Enterprise Inventory &amp; Billing Platform
              </div>
              <h1 className="text-[22px] sm:text-[26px] font-black leading-tight tracking-[-0.015em] text-white">
                {summary
                  ? `${formatNumber(summary.items.total_items)} products ready.`
                  : "Every SKU, always accurate."}
              </h1>
              <p
                className="mt-1.5 max-w-[560px] text-[13.5px] leading-snug"
                style={{ color: "rgba(255,255,255,0.86)" }}
              >
                Live view across masters, purchase inward, GST sales billing, stock ledgers and reporting.
              </p>

              <ul className="mt-3.5 grid gap-x-6 gap-y-1.5 sm:grid-cols-2">
                {highlights.map((text) => (
                  <li key={text} className="flex items-center gap-2 text-[12.5px] text-white">
                    <span className="ls-mint-pill !h-[18px] !w-[18px]">
                      <ArrowUp className="h-2.5 w-2.5 stroke-[3]" />
                    </span>
                    <span className="font-bold truncate">{text}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Right Compact Slate-Ice Action Panel */}
            <div className="ls-panel-ice w-full shrink-0 lg:w-[320px] p-3.5 shadow-lg">
              <div className="mb-2 flex items-center justify-between">
                <h2 className="text-[14px] font-black" style={{ color: "var(--text)" }}>
                  Quick Operations
                </h2>
                <span className="text-[11px] font-bold" style={{ color: "var(--muted)" }}>
                  Shortcuts
                </span>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <Link href="/purchase-orders" className="ls-btn-secondary w-full !justify-start !h-[32px] !px-2.5 !text-[12px]">
                  <ShoppingCart className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--dark)" }} />
                  New PO
                </Link>
                <Link href="/sales-invoices" className="ls-btn-secondary w-full !justify-start !h-[32px] !px-2.5 !text-[12px]">
                  <Receipt className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--dark)" }} />
                  Sales Invoice
                </Link>
                <Link href="/purchase-invoices" className="ls-btn-secondary w-full !justify-start !h-[32px] !px-2.5 !text-[12px]">
                  <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--dark)" }} />
                  Purchase Bill
                </Link>
                <Link href="/imports" className="ls-btn-secondary w-full !justify-start !h-[32px] !px-2.5 !text-[12px]">
                  <UploadCloud className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--dark)" }} />
                  Bulk Import
                </Link>
              </div>

              <Link href="/items" className="ls-btn-primary mt-2 w-full !h-[34px] !text-[12.5px]">
                <Boxes className="h-3.5 w-3.5" />
                Open Item Master
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* BAND 2: Key Metrics Strip */}
      <section className="mx-auto max-w-[1400px] px-5 pt-5 pb-2 sm:px-8">
        <div>
          <div className="grid gap-4 sm:grid-cols-2">
            {kpis.map((k) => {
              const Icon = k.icon;
              return (
                <div key={k.label} className="ls-card ls-card-lift p-5">
                  <div className="flex items-center justify-between gap-3">
                    <span
                      className="text-[12px] font-bold uppercase tracking-wider"
                      style={{ color: "var(--muted)" }}
                    >
                      {k.label}
                    </span>
                    <div
                      className="flex h-9 w-9 items-center justify-center rounded-lg"
                      style={{ background: "var(--soft)", color: "var(--dark)" }}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                  </div>
                  <div className="ls-kpi-number mt-3">{k.value}</div>
                  <Link
                    href={k.href}
                    className="mt-2 inline-flex items-center gap-1.5 text-[13px] font-bold hover:underline"
                    style={{ color: "var(--link)" }}
                  >
                    {k.linkText}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* BAND 3: Functional Workflow Modules */}
      <section className="mx-auto max-w-[1400px] px-5 py-12 sm:px-8">
        <div className="mb-7 max-w-2xl">
          <div
            className="text-[11px] font-bold uppercase tracking-[0.14em]"
            style={{ color: "var(--accent)" }}
          >
            End-to-End Architecture
          </div>
          <h2 className="mt-1.5 text-[26px] font-black tracking-tight" style={{ color: "var(--text)" }}>
            Built for complete operational control
          </h2>
        </div>

        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {workflows.map((w) => {
            const Icon = w.icon;
            return (
              <div
                key={w.step}
                className="flex flex-col rounded-2xl p-6 transition-transform duration-150 hover:-translate-y-1"
                style={{ background: w.bg }}
              >
                <div className="mb-5 flex items-start gap-4">
                  <div
                    className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-white/90 shadow-sm"
                    style={{ color: "var(--dark)" }}
                  >
                    <Icon className="h-6 w-6" />
                  </div>
                  <div className="min-w-0">
                    <div
                      className="text-[12px] font-bold tracking-wider"
                      style={{ color: "#3d4f6f" }}
                    >
                      {w.step}
                    </div>
                    <h3
                      className="mt-0.5 text-[16.5px] font-black leading-tight"
                      style={{ color: "var(--dark)" }}
                    >
                      {w.title}
                    </h3>
                    <div
                      className="mt-1 text-[10.5px] font-bold uppercase tracking-wider"
                      style={{ color: "#4d5e7a" }}
                    >
                      {w.tag}
                    </div>
                  </div>
                </div>
                <p
                  className="flex-1 text-[13.5px] leading-relaxed"
                  style={{ color: "#1d2d4e" }}
                >
                  {w.desc}
                </p>
                <Link
                  href={w.href}
                  className="mt-5 inline-flex items-center gap-1.5 text-[13.5px] font-bold hover:underline"
                  style={{ color: "var(--dark)" }}
                >
                  {w.cta}
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            );
          })}
        </div>
      </section>

      {/* BAND 4: Recent Bulk Imports & Quick Shortcuts */}
      <section className="mx-auto max-w-[1400px] px-5 pb-14 sm:px-8">
        <div className="ls-bottom-grid">
          <div className="ls-card overflow-hidden">
            <div
              className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-4"
              style={{ borderColor: "var(--card-edge)" }}
            >
              <h2 className="text-[16px] font-black" style={{ color: "var(--text)" }}>
                Recent bulk imports
              </h2>
              <Link href="/imports" className="ls-btn-sm">
                New import
              </Link>
            </div>

            {!summary || summary.recentImports.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-3 px-6 py-10 text-center">
                <p className="text-[14px]" style={{ color: "var(--muted)" }}>
                  No bulk imports yet. Upload an Excel workbook to add products in the background.
                </p>
                <Link href="/imports" className="ls-btn-primary">
                  <UploadCloud className="h-4 w-4" />
                  New import
                </Link>
              </div>
            ) : (
              <div className="table-scroll">
                <table className="w-full min-w-[520px] text-left text-[14px]">
                  <thead>
                    <tr
                      className="border-b text-[12px] font-bold uppercase tracking-wider"
                      style={{ borderColor: "var(--card-edge)", color: "var(--muted)", background: "#f8fafd" }}
                    >
                      <th className="px-5 py-3">File</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Inserted</th>
                      <th className="px-5 py-3 text-right">Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    {summary.recentImports.map((b) => (
                      <tr
                        key={b.id}
                        className="border-b last:border-b-0 hover:bg-[#f8fafd]"
                        style={{ borderColor: "var(--card-edge)" }}
                      >
                        <td className="px-5 py-3.5 font-bold" style={{ color: "var(--text)" }}>
                          {b.file_name}
                        </td>
                        <td className="px-4 py-3.5">
                          <StatusBadge
                            label={b.status}
                            tone={b.status === "COMPLETED" ? "emerald" : "amber"}
                          />
                        </td>
                        <td className="px-4 py-3.5 text-right font-bold" style={{ color: "var(--text)" }}>
                          {formatNumber(b.inserted_rows)}
                        </td>
                        <td className="px-5 py-3.5 text-right" style={{ color: "var(--muted)" }}>
                          {formatDateTime(b.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="ls-card p-5">
            <h2 className="mb-4 text-[16px] font-black" style={{ color: "var(--text)" }}>
              Module shortcuts
            </h2>
            <div className="space-y-2.5">
              {[
                { href: "/items", label: "Add & search products", icon: Boxes },
                { href: "/purchase-invoices", label: "Purchase invoices", icon: FileSpreadsheet },
                { href: "/sales-invoices", label: "Sales invoices & PDF", icon: Receipt },
                { href: "/reports", label: "Reports & exports", icon: FileBarChart2 },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className="ls-btn-secondary w-full !justify-between !px-4"
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="h-4 w-4" style={{ color: "var(--accent)" }} />
                      <span>{item.label}</span>
                    </span>
                    <ArrowRight className="h-4 w-4" style={{ color: "var(--muted)" }} />
                  </Link>
                );
              })}
            </div>
          </div>
        </div>
      </section>
    </AppShell>
  );
}
