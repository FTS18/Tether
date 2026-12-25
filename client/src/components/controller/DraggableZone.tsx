import { useRef } from "react";
import type { ReactNode } from "react";
import type { LayoutZoneId, ZoneTransform } from "@/hooks/useLayoutEditor";

interface DraggableZoneProps {
  zoneId: LayoutZoneId;
  label: string;
  transform: ZoneTransform;
  editing: boolean;
  onUpdate: (zone: LayoutZoneId, patch: Partial<ZoneTransform>) => void;
  children: ReactNode;
}

export function DraggableZone({
  zoneId,
  label,
  transform,
  editing,
  onUpdate,
  children,
}: DraggableZoneProps) {
  const dragOriginRef = useRef<{ x: number; y: number; dx: number; dy: number } | null>(null);

  return (
    <div
      style={{
        transform: `translate(${transform.dx}px, ${transform.dy}px) scale(${transform.scale})`,
        transformOrigin: "center",
      }}
      className={`relative ${
        editing
          ? "cursor-grab rounded-[18px] border border-dashed border-(--accent-primary)/70 bg-(--accent-primary-soft)/35 p-1 active:cursor-grabbing"
          : ""
      }`}
      onPointerDown={
        editing
          ? (e) => {
              if ((e.target as HTMLElement).closest("button[data-resize]")) return;
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              dragOriginRef.current = {
                x: e.clientX,
                y: e.clientY,
                dx: transform.dx,
                dy: transform.dy,
              };
            }
          : undefined
      }
      onPointerMove={
        editing
          ? (e) => {
              const origin = dragOriginRef.current;
              if (!origin) return;
              onUpdate(zoneId, {
                dx: Math.round(origin.dx + (e.clientX - origin.x)),
                dy: Math.round(origin.dy + (e.clientY - origin.y)),
              });
            }
          : undefined
      }
      onPointerUp={
        editing
          ? (e) => {
              if (dragOriginRef.current) {
                e.currentTarget.releasePointerCapture(e.pointerId);
                dragOriginRef.current = null;
              }
            }
          : undefined
      }
    >
      {editing ? (
        <div className="absolute -top-6 left-1/2 z-30 flex -translate-x-1/2 items-center gap-1 rounded-full border border-(--border-strong) bg-(--bg-surface) px-2 py-0.5 font-mono text-[10px] text-(--text-primary)">
          <span className="mr-1 text-(--text-muted)">{label}</span>
          <button
            type="button"
            data-resize="minus"
            aria-label={`Shrink ${label}`}
            onClick={() => onUpdate(zoneId, { scale: Number((transform.scale - 0.1).toFixed(2)) })}
            className="px-1 text-(--accent-primary)"
          >
            -
          </button>
          <span>{Math.round(transform.scale * 100)}%</span>
          <button
            type="button"
            data-resize="plus"
            aria-label={`Enlarge ${label}`}
            onClick={() => onUpdate(zoneId, { scale: Number((transform.scale + 0.1).toFixed(2)) })}
            className="px-1 text-(--accent-primary)"
          >
            +
          </button>
        </div>
      ) : null}
      <div className={editing ? "pointer-events-none" : ""}>{children}</div>
    </div>
  );
}
