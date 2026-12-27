"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowUp, Lock, ShieldCheck } from "lucide-react";

export default function LoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch("/api/v1/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message || "Sign in failed.");
        return;
      }
      router.replace("/");
    } catch {
      setError("Network error. Ensure the server and PostgreSQL database are running.");
    } finally {
      setLoading(false);
    }
  }

  const bullets = [
    "99.9% transaction-backed stock accuracy",
    "Instant SKU lookup across 1,00,000+ products",
    "GST-ready invoicing & automated audit logs",
  ];

  return (
    <div
      className="flex min-h-screen items-center justify-center p-6 sm:p-10"
      style={{
        background: "linear-gradient(135deg, #f8fafd 0%, #eef3f9 55%, #fdf2f1 100%)",
      }}
    >
      <div className="grid w-full max-w-5xl items-center gap-10 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <div className="mb-8 flex items-center gap-4 pt-2">
            <div
              className="overflow-hidden rounded-xl shadow-md shrink-0"
              style={{ background: "#000000" }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/roman-logo.jpg"
                alt="Roman Accessories"
                className="h-16 w-auto object-contain"
              />
            </div>
            <div className="leading-none">
              <div
                className="text-[22px] font-black tracking-[0.08em] uppercase"
                style={{ color: "var(--dark)" }}
              >
                Roman Accessories
              </div>
              <div className="mt-1.5 text-[12px] font-bold uppercase tracking-wider" style={{ color: "var(--muted)" }}>
                Inventory Management System
              </div>
            </div>
          </div>

          <div
            className="mb-3 text-[11px] font-bold uppercase tracking-[0.14em]"
            style={{ color: "var(--accent)" }}
          >
            Enterprise Inventory &amp; Billing System
          </div>
          <p className="mt-2 max-w-xl text-[16px] leading-relaxed" style={{ color: "#3d4f6f" }}>
            One live view of stock across masters, purchase inward, sales invoices, GST summaries
            and cloud reporting.
          </p>

          <ul className="mt-7 space-y-3">
            {bullets.map((text) => (
              <li key={text} className="flex items-center gap-3 text-[15px]" style={{ color: "var(--dark)" }}>
                <span className="ls-mint-pill">
                  <ArrowUp className="h-3.5 w-3.5 stroke-[2.75]" />
                </span>
                <span className="font-bold">{text}</span>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-5">
          <div
            className="rounded-2xl border bg-white p-7 sm:p-8"
            style={{
              borderColor: "var(--card-edge)",
              boxShadow: "0 14px 36px rgba(22, 35, 72, 0.08)",
            }}
          >
            <div className="mb-6 flex items-center gap-3">
              <div
                className="flex h-10 w-10 items-center justify-center rounded-lg"
                style={{ background: "#f4f7fb", color: "var(--dark)", border: "1px solid var(--card-edge)" }}
              >
                <Lock className="h-4 w-4" />
              </div>
              <div>
                <h2 className="text-[20px] font-black" style={{ color: "var(--text)" }}>
                  Sign in
                </h2>
                <p className="text-[13px]" style={{ color: "var(--muted)" }}>
                  Use your personal office account
                </p>
              </div>
            </div>

            {error && (
              <div
                className="mb-4 flex items-start gap-2 rounded-lg border px-3.5 py-2.5 text-[13px] font-bold"
                style={{ background: "#fff5f4", borderColor: "#f3c1bd", color: "var(--accent-edge)" }}
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-[13px] font-bold" style={{ color: "var(--text)" }}>
                  Username / Email*
                </label>
                <input
                  type="text"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="1234"
                  className="ls-input"
                />
              </div>

              <div>
                <label className="mb-1.5 block text-[13px] font-bold" style={{ color: "var(--text)" }}>
                  Password*
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="ls-input"
                />
              </div>

              <button type="submit" disabled={loading} className="ls-btn-primary mt-2 w-full !h-[44px]">
                {loading ? "Signing in…" : "Sign in"}
              </button>
            </form>

            <div className="mt-5 flex items-center gap-2 text-[12px]" style={{ color: "var(--muted)" }}>
              <ShieldCheck className="h-4 w-4 shrink-0" style={{ color: "var(--mint)" }} />
              <span>Role-based access &amp; encrypted sessions</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
