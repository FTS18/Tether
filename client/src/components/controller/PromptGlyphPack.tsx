import type { ControllerType } from "@/types/controller";

export type PromptTheme = "modern" | "pixel" | "minimal";

export type PromptActionId =
  | "south"
  | "east"
  | "west"
  | "north"
  | "lb"
  | "rb"
  | "lt"
  | "rt"
  | "dpad"
  | "leftStick"
  | "rightStick"
  | "ls"
  | "rs"
  | "back"
  | "start"
  | "guide";

interface PromptGlyphProps {
  action: PromptActionId;
  controllerType: ControllerType;
  theme: PromptTheme;
  label: string;
  className?: string;
}

function PixelFaceSvg({ action, controllerType }: { action: PromptActionId; controllerType: ControllerType }) {
  if (controllerType === "ds4") {
    switch (action) {
      case "south":
        return (
          <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="h-5 w-5" fill="currentColor">
            <path d="M3 3h2v2H3zm2 2h2v2H5zm2 2h2v2H7zm2-2h2v2H9zm2-2h2v2h-2zM5 9h2v2H5zm-2 2h2v2H3zm6-2h2v2H9zm2 2h2v2h-2z" />
          </svg>
        );
      case "east":
        return (
          <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="h-5 w-5" fill="currentColor">
            <path d="M5 2h6v2H5zm-2 2h2v2H3zm8 0h2v2h-2zM2 6h2v4H2zm10 0h2v4h-2zM3 10h2v2H3zm8 0h2v2h-2zm-6 2h6v2H5z" />
          </svg>
        );
      case "west":
        return (
          <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="h-5 w-5" fill="currentColor">
            <path d="M3 3h10v2H3zm0 8h10v2H3zm0-6h2v6H3zm8 0h2v6h-2z" />
          </svg>
        );
      case "north":
        return (
          <svg viewBox="0 0 16 16" shapeRendering="crispEdges" className="h-5 w-5" fill="currentColor">
            <path d="M7 2h2v2H7zM6 4h1v2H6zm3 0h1v2H9zM5 6h1v2H5zm5 0h1v2h-1zM4 8h1v2H4zm7 0h1v2h-1zM3 10h10v2H3z" />
          </svg>
        );
      default:
        break;
    }
  }

  return null;
}

export function PromptGlyph({
  action,
  controllerType,
  theme,
  label,
  className = "",
}: PromptGlyphProps) {
  if (action === "dpad") {
    return (
      <svg
        viewBox="0 0 16 16"
        shapeRendering={theme === "pixel" ? "crispEdges" : "geometricPrecision"}
        className={`h-4 w-4 ${className}`}
        fill="currentColor"
      >
        <path d="M6 2h4v4h4v4h-4v4H6v-4H2V6h4V2z" />
      </svg>
    );
  }

  if (action === "leftStick" || action === "rightStick" || action === "ls" || action === "rs") {
    const text =
      action === "leftStick"
        ? "L"
        : action === "rightStick"
          ? "R"
          : action === "ls"
            ? "L3"
            : "R3";
    return (
      <span
        className={`inline-flex h-5 min-w-5 items-center justify-center rounded-full border border-current px-1 font-mono text-[10px] font-bold leading-none ${
          theme === "pixel" ? "pixel-crisp rounded-none" : ""
        } ${className}`}
      >
        {text}
      </span>
    );
  }

  const isFace = action === "south" || action === "east" || action === "west" || action === "north";

  if (isFace && controllerType === "ds4") {
    if (theme === "pixel") {
      return <PixelFaceSvg action={action} controllerType="ds4" />;
    }
    const strokeWidth = theme === "minimal" ? "1.6" : "2.2";
    switch (action) {
      case "south":
        return (
          <svg viewBox="0 0 24 24" className={`h-5 w-5 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth}>
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        );
      case "east":
        return (
          <svg viewBox="0 0 24 24" className={`h-5 w-5 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth}>
            <circle cx="12" cy="12" r="7" />
          </svg>
        );
      case "west":
        return (
          <svg viewBox="0 0 24 24" className={`h-5 w-5 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth}>
            <rect x="6" y="6" width="12" height="12" rx={theme === "minimal" ? "0" : "1.5"} />
          </svg>
        );
      case "north":
        return (
          <svg viewBox="0 0 24 24" className={`h-5 w-5 ${className}`} fill="none" stroke="currentColor" strokeWidth={strokeWidth}>
            <path d="M12 5.5l7.5 13h-15z" strokeLinejoin="round" />
          </svg>
        );
    }
  }

  return (
    <span
      className={`leading-none ${
        theme === "pixel"
          ? "prompt-display tracking-normal"
          : theme === "minimal"
            ? "font-mono text-[13px] font-medium tracking-wider"
            : "font-semibold tracking-tight"
      } ${className}`}
    >
      {label}
    </span>
  );
}
