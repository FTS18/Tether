type DotTone = "idle" | "live" | "warn" | "error";

interface StatusDotProps {
  tone: DotTone;
}

const DOT_CLASSES: Record<DotTone, string> = {
  idle: "bg-(--text-muted)",
  live: "bg-(--accent-emerald)",
  warn: "bg-(--accent-amber)",
  error: "bg-(--accent-coral)",
};

export function StatusDot({ tone }: StatusDotProps) {
  return <span aria-hidden="true" className={`inline-block h-2 w-2 shrink-0 rounded-full ${DOT_CLASSES[tone]}`} />;
}
