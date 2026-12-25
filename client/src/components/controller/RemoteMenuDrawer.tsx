import { MousePointerClick, RotateCcw, X } from "lucide-react";
import type { ControllerType } from "@/types/controller";
import { ActionRow, DrawerSection, SwitchRow } from "@/components/controller/DrawerPrimitives";

interface RemoteMenuDrawerProps {
  roomCode: string;
  controllerType: ControllerType;
  followAuto: boolean;
  showHints: boolean;
  showMacros: boolean;
  rumbleEnabled: boolean;
  gyroEnabled: boolean;
  isRacing: boolean;
  gyroError: string | null;
  p2pActive: boolean;
  onChangeDevice: (kind: ControllerType) => void;
  onSetFollowAuto: (follow: boolean) => void;
  onToggleHints: () => void;
  onToggleMacros: () => void;
  onToggleRumble: () => void;
  onToggleGyro: () => void;
  onOpenTrackpad: () => void;
  onResetInputs: () => void;
  onClose: () => void;
}

export function RemoteMenuDrawer(props: RemoteMenuDrawerProps) {
  const { controllerType, followAuto } = props;
  const showGyroToggle = props.isRacing || controllerType === "ds4";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Remote controller menu"
      onClick={props.onClose}
      className="fixed inset-0 z-40 flex justify-end bg-(--bg-scrim) backdrop-blur-sm"
    >
      <aside
        onClick={(e) => e.stopPropagation()}
        className="flex h-full w-full max-w-sm flex-col border-l border-(--border-strong) bg-(--bg-surface)"
      >
        <div className="flex items-center justify-between border-b border-(--border-subtle) px-4 py-3">
          <div>
            <h2 className="text-(length:--text-base) font-semibold text-(--text-primary)">
              Remote Menu
            </h2>
            <p className="font-mono text-[10px] text-(--text-muted)">
              {props.roomCode} · {props.p2pActive ? "P2P DataChannel" : "Cloud Relay"}
            </p>
          </div>
          <button
            type="button"
            onClick={props.onClose}
            aria-label="Close remote menu"
            className="inline-flex h-9 w-9 items-center justify-center rounded-[10px] border border-(--border-subtle) bg-(--bg-elevated) text-(--text-secondary) hover:text-(--text-primary)"
          >
            <X className="h-4 w-4" strokeWidth={1.5} />
          </button>
        </div>

        <div className="flex-1 space-y-3.5 overflow-y-auto px-4 py-3.5">
          <DrawerSection title="Controller">
            <div className="space-y-2.5 p-1.5">
              <div className="grid grid-cols-2 gap-1 rounded-[10px] bg-(--bg-surface) p-1">
                {(["xbox360", "ds4"] as const).map((kind) => (
                  <button
                    key={kind}
                    type="button"
                    onClick={() => props.onChangeDevice(kind)}
                    className={`rounded-[7px] py-1.5 text-(length:--text-xs) font-medium transition-colors ${
                      controllerType === kind
                        ? "bg-(--accent-primary) text-(--bg-well)"
                        : "text-(--text-secondary) hover:text-(--text-primary)"
                    }`}
                  >
                    {kind === "xbox360" ? "Xbox 360" : "DualShock 4"}
                  </button>
                ))}
              </div>
              <SwitchRow
                label="Auto-follow game profile"
                checked={followAuto}
                onToggle={() => props.onSetFollowAuto(!followAuto)}
              />
            </div>
          </DrawerSection>

          <DrawerSection title="Feedback & HUD">
            <SwitchRow label="Hints" checked={props.showHints} onToggle={props.onToggleHints} />
            <SwitchRow label="Macros" checked={props.showMacros} onToggle={props.onToggleMacros} />
            <SwitchRow label="Rumble" checked={props.rumbleEnabled} onToggle={props.onToggleRumble} />
            {showGyroToggle ? (
              <SwitchRow
                label={props.isRacing ? "Gyro Steering" : "6-Axis Gyro"}
                checked={props.gyroEnabled}
                onToggle={props.onToggleGyro}
              />
            ) : null}
          </DrawerSection>

          <DrawerSection title="Tools">
            <ActionRow
              icon={<MousePointerClick className="h-4 w-4" strokeWidth={1.5} />}
              label="LOQ Trackpad"
              onClick={props.onOpenTrackpad}
            />
          </DrawerSection>

          {props.gyroError ? (
            <p className="px-1 text-(length:--text-xs) text-(--text-secondary)">
              {props.gyroError}
            </p>
          ) : null}
        </div>

        <footer className="border-t border-(--border-subtle) px-4 py-3">
          <button
            type="button"
            onClick={props.onResetInputs}
            className="flex w-full items-center justify-center gap-2 rounded-[12px] border border-(--accent-coral)/55 bg-(--accent-coral)/14 px-4 py-2.5 text-(length:--text-sm) font-semibold text-(--accent-coral) hover:bg-(--accent-coral)/22"
          >
            <RotateCcw className="h-4 w-4" strokeWidth={1.5} />
            <span>Reset Stuck Inputs</span>
          </button>
        </footer>
      </aside>
    </div>
  );
}
