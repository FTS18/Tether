import { ChevronRight } from "lucide-react";
import type { ReactNode } from "react";

export function DrawerSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <h3 className="px-1 font-mono text-[11px] font-medium uppercase tracking-wider text-(--text-muted)">
        {title}
      </h3>
      <div className="rounded-[14px] border border-(--border-subtle) bg-(--bg-well)/85 p-1.5">
        {children}
      </div>
    </section>
  );
}

export function SwitchRow({
  label,
  checked,
  onToggle,
}: {
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={onToggle}
      className="flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-left text-(length:--text-sm) text-(--text-primary) transition-colors hover:bg-(--bg-elevated)"
    >
      <span>{label}</span>
      <span
        aria-hidden="true"
        className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${
          checked ? "bg-(--accent-primary)" : "bg-(--bg-pressed)"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-4 w-4 rounded-full transition-transform ${
            checked ? "translate-x-4 bg-(--bg-well)" : "translate-x-0 bg-(--text-primary)"
          }`}
        />
      </span>
    </button>
  );
}

export function ActionRow({
  icon,
  label,
  meta,
  active = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  meta?: string;
  active?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-between rounded-[10px] px-3 py-2 text-left text-(length:--text-sm) text-(--text-primary) transition-colors hover:bg-(--bg-elevated)"
    >
      <span className="inline-flex items-center gap-2.5">
        <span className={active ? "text-(--accent-primary)" : "text-(--text-secondary)"}>
          {icon}
        </span>
        <span>{label}</span>
      </span>
      <span className="inline-flex items-center gap-1.5">
        {meta ? (
          <span
            className={`font-mono text-[11px] uppercase ${
              active ? "text-(--accent-primary)" : "text-(--text-muted)"
            }`}
          >
            {meta}
          </span>
        ) : null}
        <ChevronRight className="h-4 w-4 text-(--text-muted)" strokeWidth={1.5} />
      </span>
    </button>
  );
}
