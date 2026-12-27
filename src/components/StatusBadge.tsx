import { cn } from "@/lib/utils";

type Tone = "teal" | "slate" | "amber" | "rose" | "blue" | "emerald";

/* Strictly limited to approved CSS variables — zero purple, brown, or green */
export function StatusBadge({
  label,
  tone = "slate",
  className,
}: {
  label: string;
  tone?: Tone;
  className?: string;
}) {
  const isStrong = tone === "emerald" || tone === "teal" || tone === "rose";
  const isMuted = tone === "slate";

  return (
    <span
      style={{
        backgroundColor: isStrong ? "var(--soft)" : isMuted ? "var(--bg)" : "var(--bg-light)",
        color: isStrong ? "var(--accent-edge)" : isMuted ? "var(--muted)" : "var(--text)",
        borderColor: isStrong ? "var(--soft-edge)" : "var(--card-edge)",
        fontSize: "14px",
      }}
      className={cn(
        "inline-flex items-center rounded-full border-2 px-3 py-1 font-bold leading-none whitespace-nowrap",
        className
      )}
    >
      {label}
    </span>
  );
}
