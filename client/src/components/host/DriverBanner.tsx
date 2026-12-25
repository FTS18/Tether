import { AlertTriangle, Terminal } from "lucide-react";
import type { DriverStatus } from "@/types/controller";
import { Badge } from "@/components/ui/Badge";

interface DriverBannerProps {
  driver: DriverStatus;
}

export function DriverBanner({ driver }: DriverBannerProps) {
  if (driver.kind === "vigem" && driver.available) {
    return null;
  }

  return (
    <div
      role="status"
      className="flex flex-col justify-between gap-3 rounded-(--radius-card) border border-(--accent-amber)/30 bg-(--accent-amber-soft) p-4 sm:flex-row sm:items-center"
    >
      <div className="flex items-start gap-3">
        <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-(--accent-amber)" strokeWidth={1.5} />
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-(length:--text-sm) font-semibold text-(--text-primary)">
              Running in Simulation Mode
            </p>
            <Badge tone="warning">No ViGEmBus</Badge>
          </div>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Inputs are validated and streamed live, but Windows will not receive virtual controller
            events until ViGEmBus is installed.
          </p>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-2 rounded-[10px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2 font-mono text-(length:--text-xs) text-(--text-primary)">
        <Terminal className="h-3.5 w-3.5 text-(--accent-amber)" strokeWidth={1.5} />
        <code>.\scripts\install-vigembus.ps1</code>
      </div>
    </div>
  );
}
