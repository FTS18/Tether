import type { ReactNode } from "react";

interface EmptyStateProps {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}

export function EmptyState({ icon, title, description, action }: EmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-(--radius-card) border border-dashed border-(--border-strong) bg-(--bg-well) px-6 py-10 text-center">
      <div className="text-(--text-muted)">{icon}</div>
      <div className="space-y-1">
        <p className="text-(length:--text-sm) font-semibold text-(--text-primary)">{title}</p>
        <p className="max-w-xs text-(length:--text-xs) text-(--text-secondary)">{description}</p>
      </div>
      {action ? <div className="pt-1">{action}</div> : null}
    </div>
  );
}
