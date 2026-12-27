import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { z } from "zod";
import { requestJson } from "@/lib/apiClient";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

const checkItemSchema = z.object({
  id: z.string(),
  label: z.string(),
  status: z.enum(["ok", "warn", "missing"]),
  detail: z.string(),
  action: z.string().nullable().optional(),
});

export const systemChecksSchema = z.object({
  version: z.string(),
  privacyMode: z.boolean(),
  updaterConfigured: z.boolean(),
  updateFeedUrl: z.string().optional(),
  items: z.array(checkItemSchema),
});

const actionResultSchema = z.object({
  ok: z.boolean().optional(),
  message: z.string().optional(),
});

const updateCheckSchema = z.object({
  configured: z.boolean(),
  currentVersion: z.string(),
  latestVersion: z.string().optional(),
  updateAvailable: z.boolean(),
  message: z.string().optional(),
  error: z.string().optional(),
});

export type SystemChecks = z.infer<typeof systemChecksSchema>;

const ACTION_LABELS: Record<string, { label: string; endpoint: string }> = {
  install_vigem: { label: "Install", endpoint: "/api/system/install-vigembus" },
  install_ffmpeg: { label: "Install", endpoint: "/api/system/install-ffmpeg" },
  allow_firewall: { label: "Allow", endpoint: "/api/system/allow-firewall" },
};

interface SystemSetupCardProps {
  report: SystemChecks | null;
  onRefresh: () => void;
  onOpenLocalPad: () => void;
  onError: (msg: string) => void;
}

export function SystemSetupCard({
  report,
  onRefresh,
  onOpenLocalPad,
  onError,
}: SystemSetupCardProps) {
  const [note, setNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (!report) return null;

  const visibleItems = report.items.filter(
    (item) => item.id !== "privacy" && item.id !== "tls",
  );
  const tlsItem = report.items.find((item) => item.id === "tls");

  const runAction = async (actionKey: string) => {
    const spec = ACTION_LABELS[actionKey];
    if (!spec) return;
    setBusy(true);
    setNote(null);
    try {
      const res = await requestJson(spec.endpoint, actionResultSchema, { method: "POST" });
      if (res.message) setNote(res.message);
      window.setTimeout(() => onRefresh(), 2000);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  };

  const checkUpdates = async () => {
    setBusy(true);
    setNote(null);
    try {
      const res = await requestJson("/api/system/update-check", updateCheckSchema);
      if (res.error) {
        setNote(res.error);
      } else if (res.updateAvailable) {
        setNote(`Update available: v${res.latestVersion} (current v${res.currentVersion}).`);
      } else {
        setNote(`Up to date (v${res.currentVersion}).`);
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Update check failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="space-y-0.5">
          <h2 className="flex items-center gap-1.5 text-(length:--text-base) font-semibold text-(--text-primary)">
            <ShieldCheck className="h-4 w-4 text-(--accent-emerald)" strokeWidth={1.5} />
            System Setup
          </h2>
          <p className="text-(length:--text-xs) text-(--text-secondary)">
            v{report.version} · Local-only · Zero accounts
          </p>
        </div>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy}
          onClick={onRefresh}
          aria-label="Re-check setup"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.5} />
        </Button>
      </div>

      <ul className="space-y-1.5">
        {visibleItems.map((item) => {
          const actionSpec = item.action ? ACTION_LABELS[item.action] : undefined;
          return (
            <li
              key={item.id}
              className="flex items-center justify-between gap-2 rounded-[2px] border border-(--border-subtle) bg-(--bg-well) px-3 py-2"
            >
              <div className="flex min-w-0 items-center gap-2">
                {item.status === "ok" ? (
                  <CheckCircle2
                    className="h-3.5 w-3.5 shrink-0 text-(--accent-emerald)"
                    strokeWidth={1.5}
                  />
                ) : (
                  <AlertTriangle
                    className="h-3.5 w-3.5 shrink-0 text-(--accent-amber)"
                    strokeWidth={1.5}
                  />
                )}
                <div className="min-w-0">
                  <p className="truncate text-(length:--text-xs) font-medium text-(--text-primary)">
                    {item.label}
                  </p>
                  <p className="truncate text-[11px] text-(--text-muted)">{item.detail}</p>
                </div>
              </div>
              {actionSpec ? (
                <Button
                  variant="surface"
                  size="sm"
                  disabled={busy}
                  onClick={() => void runAction(item.action!)}
                >
                  {actionSpec.label}
                </Button>
              ) : null}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-(--border-subtle) pt-2.5">
        {report.updaterConfigured ? (
          <Button variant="surface" size="sm" disabled={busy} onClick={() => void checkUpdates()}>
            Check for Updates
          </Button>
        ) : null}
        <button
          type="button"
          onClick={onOpenLocalPad}
          className="inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-wider text-(--text-secondary) hover:text-(--text-primary)"
        >
          <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.5} />
          Test Controller Here
        </button>
      </div>

      {tlsItem ? (
        <p className="text-[11px] text-(--text-muted)">
          Browser HTTPS: {tlsItem.detail} (Android APK uses port 8767 with no Root CA.)
        </p>
      ) : null}

      {note ? (
        <p className="text-(length:--text-xs) text-(--text-secondary)">{note}</p>
      ) : null}
    </Card>
  );
}
