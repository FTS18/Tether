import { useCallback, useRef } from "react";
import type React from "react";
import { triggerHaptic } from "@/lib/haptics";
import {
  computePointerStep,
  pointerCentroid,
  pointerDistance,
} from "@/lib/trackpadMath";
import type { PointerPoint, TrackpadCommand } from "@/lib/trackpadMath";

interface UseLoqTrackpadOptions {
  sensitivity: number;
  naturalScroll: boolean;
  multiFingerGestures: boolean;
  send: (payload: TrackpadCommand) => void;
  onStatus?: (label: string) => void;
}

const TAP_MAX_MS = 230;
const TAP_MAX_DRIFT_PX = 10;
const DOUBLE_TAP_WINDOW_MS = 290;
const SWIPE_TRIGGER_PX = 42;
const SCROLL_SCALE = 2.6;
const ZOOM_SCALE = 2.1;

export function useLoqTrackpad({
  sensitivity,
  naturalScroll,
  multiFingerGestures,
  send,
  onStatus,
}: UseLoqTrackpadOptions) {
  const activeRef = useRef<Map<number, PointerPoint>>(new Map());
  const gestureStartMsRef = useRef(0);
  const peakFingersRef = useRef(0);
  const movedRef = useRef(0);
  const lastTapMsRef = useRef(0);
  const draggingRef = useRef(false);
  const swipeFiredRef = useRef(false);
  const startCentroidRef = useRef<PointerPoint | null>(null);
  const lastCentroidRef = useRef<PointerPoint | null>(null);
  const lastPinchDistRef = useRef<number | null>(null);
  const remMoveRef = useRef<PointerPoint>({ x: 0, y: 0 });
  const remScrollRef = useRef<PointerPoint>({ x: 0, y: 0 });
  const remZoomRef = useRef(0);

  const report = useCallback((label: string) => onStatus?.(label), [onStatus]);

  const flushMove = useCallback(
    (rawDx: number, rawDy: number) => {
      const step = computePointerStep(rawDx, rawDy, sensitivity, remMoveRef.current);
      remMoveRef.current = step.remainder;
      if (step.dx !== 0 || step.dy !== 0) {
        send({ type: "move", dx: step.dx, dy: step.dy });
      }
    },
    [send, sensitivity],
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.currentTarget.setPointerCapture(e.pointerId);
      const pt = { x: e.clientX, y: e.clientY };
      const map = activeRef.current;
      map.set(e.pointerId, pt);

      if (map.size === 1) {
        gestureStartMsRef.current = performance.now();
        peakFingersRef.current = 1;
        movedRef.current = 0;
        swipeFiredRef.current = false;
        remMoveRef.current = { x: 0, y: 0 };
        remScrollRef.current = { x: 0, y: 0 };
        remZoomRef.current = 0;
        startCentroidRef.current = pt;
        lastCentroidRef.current = pt;
        lastPinchDistRef.current = null;
        if (performance.now() - lastTapMsRef.current <= DOUBLE_TAP_WINDOW_MS) {
          draggingRef.current = true;
          send({ type: "down", button: "left" });
          triggerHaptic(8);
          report("Drag hold");
        }
        return;
      }

      peakFingersRef.current = Math.max(peakFingersRef.current, map.size);
      const pts = Array.from(map.values());
      const center = pointerCentroid(pts);
      startCentroidRef.current = center;
      lastCentroidRef.current = center;
      lastPinchDistRef.current = pts.length === 2 ? pointerDistance(pts[0]!, pts[1]!) : null;
      if (draggingRef.current) {
        draggingRef.current = false;
        send({ type: "up", button: "left" });
      }
    },
    [report, send],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const map = activeRef.current;
      if (!map.has(e.pointerId)) return;
      map.set(e.pointerId, { x: e.clientX, y: e.clientY });

      const pts = Array.from(map.values());
      const center = pointerCentroid(pts);
      const prev = lastCentroidRef.current;
      lastCentroidRef.current = center;
      if (!prev) return;

      const dx = center.x - prev.x;
      const dy = center.y - prev.y;
      movedRef.current += Math.hypot(dx, dy);

      if (pts.length === 1 && peakFingersRef.current === 1) {
        flushMove(dx, dy);
        return;
      }

      if (pts.length === 2) {
        const dist = pointerDistance(pts[0]!, pts[1]!);
        const prevDist = lastPinchDistRef.current;
        lastPinchDistRef.current = dist;
        if (prevDist !== null && Math.abs(dist - prevDist) > Math.max(3.5, Math.hypot(dx, dy) * 1.15)) {
          remZoomRef.current += (dist - prevDist) * ZOOM_SCALE;
          const z = Math.trunc(remZoomRef.current);
          if (Math.abs(z) >= 24) {
            remZoomRef.current -= z;
            send({ type: "zoom", delta: z });
            report(z > 0 ? "Zoom in" : "Zoom out");
          }
          return;
        }
        const dir = naturalScroll ? 1 : -1;
        remScrollRef.current.y += dy * SCROLL_SCALE * dir;
        remScrollRef.current.x += dx * SCROLL_SCALE * -dir;
        const delta = Math.trunc(remScrollRef.current.y);
        const deltaX = Math.trunc(remScrollRef.current.x);
        if (Math.abs(delta) >= 6 || Math.abs(deltaX) >= 6) {
          remScrollRef.current.y -= delta;
          remScrollRef.current.x -= deltaX;
          send({ type: "scroll", delta, deltaX });
          report("Scroll");
        }
        return;
      }

      if (!multiFingerGestures || swipeFiredRef.current || !startCentroidRef.current) return;
      const totalX = center.x - startCentroidRef.current.x;
      const totalY = center.y - startCentroidRef.current.y;
      if (Math.hypot(totalX, totalY) < SWIPE_TRIGGER_PX) return;
      swipeFiredRef.current = true;
      triggerHaptic(14);
      if (pts.length === 4 && Math.abs(totalX) > Math.abs(totalY)) {
        send({ type: "hotkey", key: totalX > 0 ? "desktop_right" : "desktop_left" });
        report(totalX > 0 ? "Desktop next" : "Desktop prev");
      } else if (pts.length === 3) {
        if (Math.abs(totalY) >= Math.abs(totalX)) {
          send({ type: "hotkey", key: totalY < 0 ? "task_view" : "show_desktop" });
          report(totalY < 0 ? "Task View" : "Show Desktop");
        } else {
          send({ type: "hotkey", key: totalX > 0 ? "alt_tab" : "alt_shift_tab" });
          report(totalX > 0 ? "Next App" : "Prev App");
        }
      }
    },
    [flushMove, multiFingerGestures, naturalScroll, report, send],
  );

  const handleRelease = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const map = activeRef.current;
      map.delete(e.pointerId);
      if (map.size > 0) {
        const pts = Array.from(map.values());
        lastCentroidRef.current = pointerCentroid(pts);
        lastPinchDistRef.current = pts.length === 2 ? pointerDistance(pts[0]!, pts[1]!) : null;
        return;
      }
      const elapsed = performance.now() - gestureStartMsRef.current;
      const peak = peakFingersRef.current;
      const drift = movedRef.current;
      if (draggingRef.current) {
        draggingRef.current = false;
        send({ type: "up", button: "left" });
        lastTapMsRef.current = 0;
        report("Drop");
      } else if (!swipeFiredRef.current && elapsed <= TAP_MAX_MS && drift <= TAP_MAX_DRIFT_PX) {
        if (peak === 1) {
          send({ type: "click", button: "left" });
          lastTapMsRef.current = performance.now();
          triggerHaptic(8);
          report("Left click");
        } else if (peak === 2) {
          send({ type: "click", button: "right" });
          triggerHaptic(12);
          report("Right click");
        } else if (peak === 3 && multiFingerGestures) {
          send({ type: "click", button: "middle" });
          triggerHaptic(12);
          report("Middle click");
        } else if (peak >= 4 && multiFingerGestures) {
          send({ type: "hotkey", key: "search" });
          triggerHaptic(14);
          report("Search");
        }
      }
      peakFingersRef.current = 0;
      startCentroidRef.current = null;
      lastCentroidRef.current = null;
      lastPinchDistRef.current = null;
    },
    [multiFingerGestures, report, send],
  );

  return { onPointerDown, onPointerMove, onPointerUp: handleRelease, onPointerCancel: handleRelease };
}
