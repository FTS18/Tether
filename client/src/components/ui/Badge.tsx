import type { ReactNode } from "react";

type BadgeTone = "neutral" | "accent" | "success" | "warning" | "danger";

interface BadgeProps {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}

const TONE_CLASSES: Record<BadgeTone, string> = {
  neutral: "bg-(--bg-elevated) text-(--text-secondary) border-(--border-subtle)",
  accent: "bg-(--accent-primary-soft) text-(--accent-primary) border-(--accent-primary)/25",
  success: "bg-(--accent-emerald-soft) text-(--accent-emerald) border-(--accent-emerald)/25",
  warning: "bg-(--accent-amber-soft) text-(--accent-amber) border-(--accent-amber)/25",
  danger: "bg-(--accent-coral-soft) text-(--accent-coral) border-(--accent-coral)/25",
};

export function Badge({ tone = "neutral", children, className = "" }: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-[2px] border px-2 py-0.5 text-(length:--text-xs) font-medium uppercase tracking-wider ${TONE_CLASSES[tone]} ${className}`}
    >
      {children}
    </span>
  );
}
