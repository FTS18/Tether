import type { ButtonName, ControllerType, StickState, TouchPointInput } from "@/types/controller";
import type { ButtonHints, ControllerProfile, MacroCombo } from "@/types/profile";
import type { PromptTheme } from "@/components/controller/PromptGlyphPack";
import type { LayoutMap, LayoutZoneId, ZoneTransform } from "@/hooks/useLayoutEditor";
import { ActionCluster } from "@/components/controller/ActionCluster";
import { AnalogStick } from "@/components/controller/AnalogStick";
import { DPad } from "@/components/controller/DPad";
import { DraggableZone } from "@/components/controller/DraggableZone";
import { Ds4Touchpad } from "@/components/controller/Ds4Touchpad";
import { MacroStrip } from "@/components/controller/MacroStrip";
import { MinecraftHotbarStrip } from "@/components/controller/MinecraftHotbarStrip";
import { SystemButtons } from "@/components/controller/SystemButtons";
import { TriggerCluster } from "@/components/controller/TriggerCluster";
import { parseDirectionalHints } from "@/lib/directionalHints";

interface ControllerSurfaceProps {
  profile: ControllerProfile;
  controllerType: ControllerType;
  promptTheme: PromptTheme;
  hints: ButtonHints;
  tips: string[];
  combos: MacroCombo[];
  showHints: boolean;
  showMacros: boolean;
  floatingStick: boolean;
  slidePress: boolean;
  stickDeadzone: number;
  stickCurve: number;
  opacity: number;
  layout: LayoutMap;
  editingLayout: boolean;
  livePrompts: Record<string, string>;
  relabelMode: boolean;
  onRelabel: (key: string, buttonLabel: string, currentHint: string) => void;
  onFinishRelabel: () => void;
  onUpdateZone: (zone: LayoutZoneId, patch: Partial<ZoneTransform>) => void;
  onResetLayout: () => void;
  onFinishEditing: () => void;
  onButton: (button: ButtonName, pressed: boolean) => void;
  onDpad: (dirs: ButtonName[]) => void;
  onStick: (side: "left" | "right", state: StickState) => void;
  onTrigger: (side: "lt" | "rt", value: number) => void;
  onTouch?: (touch: TouchPointInput | null) => void;
  onRunCombo: (combo: MacroCombo) => void;
}

export function ControllerSurface(props: ControllerSurfaceProps) {
  const {
    profile,
    controllerType,
    hints,
    tips,
    showHints,
    layout,
    editingLayout,
    livePrompts,
    relabelMode,
    onRelabel,
    onUpdateZone,
  } = props;
  const isFighting = profile.layoutKind === "fighting";
  const isRacing = profile.layoutKind === "racing";
  const isRetro = profile.layoutKind === "retro";

  const stickSize = isRacing
    ? "h-26 w-26 sm:h-28 sm:w-28 lg:h-38 lg:w-38"
    : "h-23 w-23 sm:h-25 sm:w-25 lg:h-34 lg:w-34";
  const dpadSize = isRetro
    ? "h-30 w-30 sm:h-32 sm:w-32 lg:h-40 lg:w-40"
    : "h-24 w-24 sm:h-26 sm:w-26 lg:h-34 lg:w-34";

  const rightStickDirs = showHints
    ? parseDirectionalHints(hints.rightStick, tips, "rightStick")
    : null;
  const dpadDirs = showHints ? parseDirectionalHints(hints.dpad, tips, "dpad") : null;
  const reserveRingLabels = Boolean(rightStickDirs || dpadDirs);

  const renderStick = (side: "left" | "right") => {
    const isLeft = side === "left";
    return (
      <DraggableZone
        zoneId={isLeft ? "leftStick" : "rightStick"}
        label={isLeft ? "L Stick" : "R Stick"}
        transform={isLeft ? layout.leftStick : layout.rightStick}
        editing={editingLayout}
        onUpdate={onUpdateZone}
      >
        <AnalogStick
          label={isLeft ? (isRacing ? "Steer" : "Left") : "Right"}
          stickCode={isLeft ? "LS" : "RS"}
          hint={showHints ? (isLeft ? hints.leftStick : hints.rightStick) : undefined}
          sizeClass={stickSize}
          deadzone={props.stickDeadzone}
          curve={props.stickCurve}
          floating={isLeft && props.floatingStick}
          clickSide={side}
          directionalHints={isLeft ? null : rightStickDirs}
          reserveRingLabels={reserveRingLabels}
          relabelMode={relabelMode}
          onRelabel={onRelabel}
          onChange={(state) => props.onStick(side, state)}
          clickLabel={
            profile.features.stickClicks
              ? isLeft
                ? profile.buttonLabels.ls
                : profile.buttonLabels.rs
              : undefined
          }
          clickHint={
            showHints && profile.features.stickClicks
              ? isLeft
                ? hints.ls
                : hints.rs
              : undefined
          }
          onClickPress={
            profile.features.stickClicks
              ? (p) => props.onButton(isLeft ? "ls" : "rs", p)
              : undefined
          }
        />
      </DraggableZone>
    );
  };

  const renderDpad = () => (
    <DraggableZone
      zoneId="dpad"
      label="D-Pad"
      transform={layout.dpad}
      editing={editingLayout}
      onUpdate={onUpdateZone}
    >
      <DPad
        hint={showHints ? hints.dpad : undefined}
        sizeClass={dpadSize}
        directionalHints={dpadDirs}
        reserveRingLabels={reserveRingLabels}
        relabelMode={relabelMode}
        onRelabel={onRelabel}
        onChange={props.onDpad}
      />
    </DraggableZone>
  );

  return (
    <section
      aria-label={`${profile.name} controller surface`}
      style={{ opacity: editingLayout ? 1 : props.opacity }}
      className="pad-surface relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-between gap-1.5 overflow-hidden px-1 pb-1.5 pt-0.5 transition-opacity sm:px-3 sm:pb-2 lg:max-w-[1440px] lg:gap-2 lg:px-8 lg:pb-6 lg:pt-2"
    >
      {editingLayout ? (
        <div className="absolute inset-x-0 top-1 z-40 flex flex-wrap items-center justify-center gap-2">
          <span className="rounded-full border border-(--accent-primary)/50 bg-(--bg-surface) px-3 py-1 font-mono text-(length:--text-xs) text-(--accent-primary)">
            Drag to move · -/+ to resize
          </span>
          <button
            type="button"
            onClick={props.onResetLayout}
            className="hw-cap rounded-full px-3 py-1 text-(length:--text-xs) text-(--text-secondary)"
          >
            Reset
          </button>
          <button
            type="button"
            onClick={props.onFinishEditing}
            className="rounded-full bg-(--accent-primary) px-3 py-1 text-(length:--text-xs) font-semibold text-(--bg-well)"
          >
            Done
          </button>
        </div>
      ) : null}

      {relabelMode && !editingLayout ? (
        <div className="absolute inset-x-0 top-1 z-40 flex items-center justify-center gap-2">
          <span className="rounded-full border border-(--accent-primary)/50 bg-(--bg-surface) px-3 py-1 font-mono text-(length:--text-xs) text-(--accent-primary)">
            Tap any control or label to rename
          </span>
          <button
            type="button"
            onClick={props.onFinishRelabel}
            className="rounded-full bg-(--accent-primary) px-3 py-1 text-(length:--text-xs) font-semibold text-(--bg-well)"
          >
            Done
          </button>
        </div>
      ) : null}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
        {profile.features.shoulders ? (
          <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:justify-between">
            <DraggableZone
              zoneId="leftTriggers"
              label="LT/LB"
              transform={layout.leftTriggers}
              editing={editingLayout}
              onUpdate={onUpdateZone}
            >
              <TriggerCluster
                side="left"
                labels={profile.buttonLabels}
                hints={hints}
                showHints={showHints}
                analog={profile.features.triggersAnalog}
                racing={isRacing}
                livePrompts={livePrompts}
                relabelMode={relabelMode}
                onRelabel={onRelabel}
                onButton={props.onButton}
                onTrigger={props.onTrigger}
              />
            </DraggableZone>
            <div className="sm:hidden">
              <DraggableZone
                zoneId="rightTriggers"
                label="RT/RB"
                transform={layout.rightTriggers}
                editing={editingLayout}
                onUpdate={onUpdateZone}
              >
                <TriggerCluster
                  side="right"
                  labels={profile.buttonLabels}
                  hints={hints}
                  showHints={showHints}
                  analog={profile.features.triggersAnalog}
                  racing={isRacing}
                  livePrompts={livePrompts}
                  relabelMode={relabelMode}
                  onRelabel={onRelabel}
                  onButton={props.onButton}
                  onTrigger={props.onTrigger}
                />
              </DraggableZone>
            </div>
          </div>
        ) : null}

        {profile.features.systemButtons ? (
          <div className="flex flex-col items-center gap-2 sm:pt-1">
            <SystemButtons labels={profile.buttonLabels} onButton={props.onButton} />
            {controllerType === "kbm" && !editingLayout ? (
              <MinecraftHotbarStrip />
            ) : null}
            {controllerType === "ds4" && props.onTouch && !editingLayout ? (
              <Ds4Touchpad onTouch={props.onTouch} />
            ) : null}
            {props.showMacros && !editingLayout ? (
              <MacroStrip combos={props.combos} onRunCombo={props.onRunCombo} />
            ) : null}
          </div>
        ) : null}

        {profile.features.shoulders ? (
          <div className="hidden sm:block">
            <DraggableZone
              zoneId="rightTriggers"
              label="RT/RB"
              transform={layout.rightTriggers}
              editing={editingLayout}
              onUpdate={onUpdateZone}
            >
              <TriggerCluster
                side="right"
                labels={profile.buttonLabels}
                hints={hints}
                showHints={showHints}
                analog={profile.features.triggersAnalog}
                racing={isRacing}
                livePrompts={livePrompts}
                relabelMode={relabelMode}
                onRelabel={onRelabel}
                onButton={props.onButton}
                onTrigger={props.onTrigger}
              />
            </DraggableZone>
          </div>
        ) : null}
      </div>

      {/* Portrait: D-Pad + Actions row above symmetrically aligned Sticks row. */}
      <div className="flex flex-1 flex-col justify-end gap-4 px-1 sm:hidden">
        <div className="grid grid-cols-2 items-center justify-items-center gap-4">
          {profile.features.dpad ? renderDpad() : <div />}

          <DraggableZone
            zoneId="actions"
            label="Buttons"
            transform={layout.actions}
            editing={editingLayout}
            onUpdate={onUpdateZone}
          >
            <ActionCluster
              controllerType={controllerType}
              promptTheme={props.promptTheme}
              labels={profile.buttonLabels}
              hints={hints}
              showHints={showHints}
              features={profile.features}
              enlarged={isFighting || isRetro}
              slidePress={props.slidePress}
              livePrompts={livePrompts}
              relabelMode={relabelMode}
              onRelabel={onRelabel}
              onButton={props.onButton}
            />
          </DraggableZone>
        </div>

        {profile.features.leftStick || profile.features.rightStick ? (
          <div className="grid grid-cols-2 items-end justify-items-center gap-2 pb-1">
            {profile.features.leftStick ? renderStick("left") : <div />}
            {profile.features.rightStick ? renderStick("right") : <div />}
          </div>
        ) : null}
      </div>

      {/* Landscape: symmetrical outer pads with both thumbsticks on the exact same baseline. */}
      <div className="hidden flex-1 items-end justify-between gap-2 pb-0.5 sm:flex lg:gap-8 lg:pb-1">
        <div className="flex items-end gap-2.5 sm:gap-3.5 lg:gap-8">
          {profile.features.leftStick ? renderStick("left") : null}
          {profile.features.dpad ? renderDpad() : null}
        </div>

        <div className="flex items-end gap-2.5 sm:gap-3.5 lg:gap-8">
          {profile.features.rightStick ? renderStick("right") : null}

          <DraggableZone
            zoneId="actions"
            label="Buttons"
            transform={layout.actions}
            editing={editingLayout}
            onUpdate={onUpdateZone}
          >
            <ActionCluster
              controllerType={controllerType}
              promptTheme={props.promptTheme}
              labels={profile.buttonLabels}
              hints={hints}
              showHints={showHints}
              features={profile.features}
              enlarged={isFighting || isRetro}
              slidePress={props.slidePress}
              livePrompts={livePrompts}
              relabelMode={relabelMode}
              onRelabel={onRelabel}
              onButton={props.onButton}
            />
          </DraggableZone>
        </div>
      </div>
    </section>
  );
}
