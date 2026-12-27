import { AlertTriangle } from "lucide-react";
import type { DriverStatus } from "@/types/controller";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";

interface DriverBannerProps {
  driver: DriverStatus;
  onOpenSetup?: () => void;
}

export function DriverBanner({ driver, onOpenSetup }: DriverBannerProps) {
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
              ViGEmBus driver missing
            </p>
            <Badge tone="warning">Simulation Only</Badge>
          </div>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            Install ViGEmBus so games detect virtual Xbox 360 and DualShock 4 controllers.
          </p>
        </div>
      </div>

      {onOpenSetup ? (
        <Button variant="surface" size="sm" onClick={onOpenSetup} className="shrink-0">
          Open Setup
        </Button>
      ) : null}
    </div>
  );
}
