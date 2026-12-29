"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  Boxes,
  Building2,
  ChevronDown,
  ClipboardList,
  FileBarChart2,
  FileSpreadsheet,
  LayoutDashboard,
  LogOut,
  Menu,
  PackageCheck,
  Plus,
  Receipt,
  RefreshCw,
  ShoppingBag,
  ShoppingCart,
  TrendingUp,
  UploadCloud,
  Users,
  X,
} from "lucide-react";
import { cn } from "@/lib/utils";

interface SessionUser {
  id: string;
  email: string;
  fullName: string;
  roles: string[];
  permissions: string[];
}

interface NavItem {
  href: string;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}

interface NavGroup {
  id: string;
  label: string;
  href?: string;
  items: NavItem[];
}

const NAV_GROUPS: NavGroup[] = [
  {
    id: "dashboard",
    label: "Overview",
    href: "/",
    items: [
      { href: "/", label: "Overview", description: "Live inventory snapshot & shortcuts", icon: LayoutDashboard },
      { href: "/dashboard", label: "Analytics", description: "Charts, trends & KPI summary", icon: TrendingUp },
    ],
  },
  {
    id: "masters",
    label: "Masters",
    items: [
      { href: "/items", label: "Items", description: "Manage SKUs, HSN, GST & photos", icon: Boxes },
      { href: "/vendors", label: "Vendors", description: "Suppliers & purchase contacts", icon: Building2 },
      { href: "/customers", label: "Customers", description: "Buyers & billing addresses", icon: Users },
      { href: "/imports", label: "Bulk Import", description: "Upload large Excel workbooks", icon: UploadCloud },
    ],
  },
  {
    id: "purchase",
    label: "Purchase",
    items: [
      { href: "/purchase-orders", label: "Purchase Orders", description: "Create & track supplier POs", icon: ShoppingCart },
      { href: "/purchase-invoices", label: "Purchase Invoices", description: "Receive stock & inward bills", icon: FileSpreadsheet },
    ],
  },
  {
    id: "sales",
    label: "Sales & GST",
    items: [
      { href: "/sales-orders", label: "Sales Orders", description: "Customer orders & availability", icon: ShoppingBag },
      { href: "/sales-invoices", label: "Sales Invoices", description: "Billing, GST & PDF invoices", icon: Receipt },
      { href: "/gst-summary", label: "GST Summary", description: "HSN & tax liability breakdown", icon: TrendingUp },
    ],
  },
  {
    id: "inventory",
    label: "Inventory",
    items: [
      { href: "/inventory", label: "Stock & Ledger", description: "Live balances & adjustments", icon: PackageCheck },
      { href: "/reports", label: "Reports", description: "Excel & PDF report exports", icon: FileBarChart2 },
    ],
  },
  {
    id: "system",
    label: "System",
    items: [
      { href: "/sync", label: "Cloud Sync", description: "One-way reporting sync status", icon: RefreshCw },
      { href: "/audit-log", label: "Audit Log", description: "Security & activity history", icon: ClipboardList },
    ],
  },
];

function isRouteActive(pathname: string, href: string): boolean {
  return href === "/" ? pathname === "/" : pathname.startsWith(href);
}

function BrandMark({ dark }: { dark?: boolean }) {
  return (
    <Link href="/" className="flex items-center gap-3 shrink-0 group py-1">
      <div
        className="overflow-hidden rounded-md shrink-0 transition-transform group-hover:scale-[1.03]"
        style={{ background: "#000000" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/roman-logo.jpg"
          alt="Roman Accessories"
          className="h-9 sm:h-11 w-auto object-contain"
        />
      </div>
      <div className="leading-none hidden sm:block">
        <div
          className="text-[14px] font-black tracking-[0.12em] uppercase"
          style={{ color: dark ? "#f5d78e" : "var(--dark)" }}
        >
          Roman Accessories
        </div>
        <div
          className="mt-1 text-[10px] font-bold tracking-wider uppercase"
          style={{ color: dark ? "rgba(220,227,240,0.72)" : "var(--muted)" }}
        >
          Inventory System
        </div>
      </div>
    </Link>
  );
}

export function AppShell({
  title,
  subtitle,
  actions,
  hideHeader,
  fullBleed,
  pageBg,
  children,
}: {
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
  hideHeader?: boolean;
  fullBleed?: boolean;
  pageBg?: string;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [user, setUser] = useState<SessionUser | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [openDropdown, setOpenDropdown] = useState<string | null>(null);
  const navRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/v1/auth/me")
      .then((r) => r.json())
      .then((j) => {
        if (j?.data?.authenticated) {
          setUser(j.data.user);
        } else {
          router.replace("/login");
        }
      })
      .catch(() => {});
  }, [router]);

  useEffect(() => {
    function handleOutside(e: MouseEvent) {
      if (navRef.current && !navRef.current.contains(e.target as Node)) {
        setOpenDropdown(null);
      }
    }
    document.addEventListener("mousedown", handleOutside);
    return () => document.removeEventListener("mousedown", handleOutside);
  }, []);

  useEffect(() => {
    setOpenDropdown(null);
    setMobileOpen(false);
  }, [pathname]);

  async function handleLogout() {
    await fetch("/api/v1/auth/logout", { method: "POST" });
    router.replace("/login");
  }

  return (
    <div className="min-h-screen flex flex-col" style={{ background: pageBg || "var(--bg)" }}>
      {/* Sticky Top Black Navigation Bar */}
      <header
        ref={navRef}
        className="sticky top-0 z-50 border-b border-white/10"
        style={{ background: "#0b0d12" }}
      >
        <div className="mx-auto flex h-[64px] sm:h-[74px] max-w-[1400px] items-center justify-between gap-3 px-4 pt-1.5 pb-1 sm:px-8">
          <BrandMark dark />

          {/* Desktop Horizontal Navigation with Dropdown Menus */}
          <nav className="hidden lg:flex items-center gap-1">
            {NAV_GROUPS.map((group) => {
              const groupActive = group.items.some((it) => isRouteActive(pathname, it.href));
              const isOpen = openDropdown === group.id;

              return (
                <div key={group.id} className="relative">
                  <button
                    type="button"
                    onClick={() => setOpenDropdown(isOpen ? null : group.id)}
                    onMouseEnter={() => setOpenDropdown(group.id)}
                    className={cn(
                      "flex items-center gap-1 rounded-lg px-3 py-1.5 text-[13.5px] font-bold transition-colors",
                      groupActive
                        ? "text-white bg-white/15"
                        : "text-white/80 hover:text-white hover:bg-white/10"
                    )}
                  >
                    <span>{group.label}</span>
                    <ChevronDown
                      className={cn("h-3.5 w-3.5 opacity-70 transition-transform", isOpen && "rotate-180")}
                    />
                  </button>

                  {isOpen && (
                    <div
                      onMouseLeave={() => setOpenDropdown(null)}
                      className="absolute left-0 top-full pt-2 w-[270px] z-50"
                    >
                      <div
                        className="rounded-xl border bg-white p-2 shadow-2xl"
                        style={{ borderColor: "var(--card-edge)" }}
                      >
                        {group.items.map((item) => {
                          const Icon = item.icon;
                          const active = isRouteActive(pathname, item.href);
                          return (
                            <Link
                              key={item.href}
                              href={item.href}
                              className={cn(
                                "flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors",
                                active ? "bg-[#f4f7fb]" : "hover:bg-[#f4f7fb]"
                              )}
                            >
                              <div
                                className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                                style={{
                                  background: active ? "var(--accent)" : "var(--soft)",
                                  color: active ? "#ffffff" : "var(--dark)",
                                }}
                              >
                                <Icon className="h-4 w-4" />
                              </div>
                              <div className="min-w-0">
                                <div
                                  className="text-[13.5px] font-bold leading-tight"
                                  style={{ color: active ? "var(--accent)" : "var(--text)" }}
                                >
                                  {item.label}
                                </div>
                                <div className="mt-0.5 text-[11.5px] leading-snug" style={{ color: "var(--muted)" }}>
                                  {item.description}
                                </div>
                              </div>
                            </Link>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </nav>

          {/* Right Action Area (clean & minimal) */}
          <div className="hidden lg:flex items-center gap-2 shrink-0">
            <Link href="/items" className="ls-btn-primary !h-[34px] !px-3.5 !text-[13px]">
              <Plus className="h-3.5 w-3.5" />
              Add product
            </Link>

            {user && (
              <button
                onClick={handleLogout}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-lg p-2 text-white/80 transition hover:bg-white/10 hover:text-white"
              >
                <LogOut className="h-4 w-4" />
              </button>
            )}
          </div>

          {/* Mobile Icon-Only Toggle */}
          <button
            type="button"
            onClick={() => setMobileOpen((v) => !v)}
            aria-label="Toggle navigation"
            className="rounded-lg p-2 text-white transition hover:bg-white/10 lg:hidden"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
        </div>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="border-t border-white/10 px-5 py-4 lg:hidden max-h-[80vh] overflow-y-auto" style={{ background: "var(--dark-edge)" }}>
            <div className="grid gap-4 sm:grid-cols-2">
              {NAV_GROUPS.map((group) => (
                <div key={group.id}>
                  <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider" style={{ color: "rgba(220,227,240,0.55)" }}>
                    {group.label}
                  </div>
                  <div className="space-y-1">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const active = isRouteActive(pathname, item.href);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          className={cn(
                            "flex items-center gap-2.5 rounded-lg px-3 py-2 text-[13.5px] transition-colors",
                            active
                              ? "bg-[var(--accent)] text-white font-bold"
                              : "text-[#dce3f0] hover:bg-white/10"
                          )}
                        >
                          <Icon className="h-4 w-4 shrink-0" />
                          <span>{item.label}</span>
                        </Link>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {user && (
              <div className="mt-4 flex items-center justify-between border-t border-white/10 pt-3">
                <div>
                  <div className="text-[13px] font-bold text-white">{user.fullName}</div>
                  <div className="text-[11px]" style={{ color: "rgba(220,227,240,0.65)" }}>
                    {user.roles.join(", ") || "USER"}
                  </div>
                </div>
                <button onClick={handleLogout} className="ls-btn-secondary !h-[36px] !px-3.5 !text-[13px]">
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </div>
            )}
          </div>
        )}
      </header>

      {/* Page Title Sub-header (for inner pages) */}
      {!hideHeader && (
        <div
          className="border-b bg-white"
          style={{ borderColor: "var(--card-edge)" }}
        >
          <div className="mx-auto flex max-w-[1400px] flex-wrap items-center justify-between gap-4 px-5 py-4 sm:px-8">
            <div className="min-w-0">
              <h1 className="ls-page-title">{title}</h1>
              {subtitle && (
                <p className="mt-0.5 text-[13.5px]" style={{ color: "var(--muted)" }}>
                  {subtitle}
                </p>
              )}
            </div>
            {actions && <div className="flex flex-wrap items-center gap-2.5">{actions}</div>}
          </div>
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        {fullBleed ? (
          children
        ) : (
          <div className="mx-auto max-w-[1400px] px-4 py-5 sm:px-8 sm:py-6">
            {children}
          </div>
        )}
      </main>

      {/* Deep Navy Footer with Terms & Conditions — shown on main Overview page only */}
      {pathname === "/" && (
      <footer
        className="mt-auto border-t border-white/10"
        style={{ background: "var(--dark)", color: "var(--on-dark)" }}
      >
        <div className="mx-auto max-w-[1400px] px-5 py-10 sm:px-8">
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-3">
              <BrandMark dark />
              <p className="text-[13px] leading-relaxed" style={{ color: "rgba(220,227,240,0.72)" }}>
                Enterprise inventory, purchase inward, GST sales billing, and real-time reporting built for scale.
              </p>
            </div>

            <div>
              <h3 className="mb-3 text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                Modules
              </h3>
              <ul className="space-y-2 text-[13.5px]">
                <li><Link href="/items" className="hover:text-white transition">Item Master</Link></li>
                <li><Link href="/purchase-orders" className="hover:text-white transition">Purchase Orders</Link></li>
                <li><Link href="/sales-invoices" className="hover:text-white transition">Sales Invoices</Link></li>
                <li><Link href="/inventory" className="hover:text-white transition">Stock &amp; Ledger</Link></li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                Compliance &amp; Data
              </h3>
              <ul className="space-y-2 text-[13.5px]">
                <li><Link href="/gst-summary" className="hover:text-white transition">GST Summary</Link></li>
                <li><Link href="/reports" className="hover:text-white transition">Reports &amp; Exports</Link></li>
                <li><Link href="/audit-log" className="hover:text-white transition">Audit Log</Link></li>
                <li><Link href="/sync" className="hover:text-white transition">Cloud Sync Status</Link></li>
              </ul>
            </div>

            <div>
              <h3 className="mb-3 text-[12px] font-bold uppercase tracking-[0.12em] text-white">
                Legal &amp; Address
              </h3>
              <ul className="space-y-2 text-[13px]">
                <li><Link href="/terms" className="font-bold text-white hover:underline">Terms &amp; Conditions</Link></li>
                <li className="pt-1 leading-relaxed" style={{ color: "rgba(220,227,240,0.78)" }}>
                  <span className="font-bold text-white">Roman Accessories</span>
                  <br />
                  Shiv Solitaire Garment Hub, Unit No. 1002, 10th Floor, Opp. JES Turf Ground, Navalkarvadi, Jogeshwari Station Road, Jogeshwari East, Mumbai – 400060
                </li>
              </ul>
            </div>
          </div>

          <div
            className="mt-8 flex flex-wrap items-center justify-between gap-4 border-t border-white/10 pt-5 text-[12.5px]"
            style={{ color: "rgba(220,227,240,0.68)" }}
          >
            <div>© {new Date().getFullYear()} Roman Accessories. All rights reserved.</div>
            <div className="flex flex-wrap items-center gap-5">
              <Link href="/terms" className="font-bold text-white hover:underline">
                Terms &amp; Conditions
              </Link>
              <span>Jogeshwari East, Mumbai – 400060</span>
            </div>
          </div>
        </div>
      </footer>
      )}
    </div>
  );
}
