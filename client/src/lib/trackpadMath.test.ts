import { describe, expect, it } from "vitest";
import { computePointerStep, pointerCentroid, pointerDistance } from "@/lib/trackpadMath";

describe("trackpadMath", () => {
  it("accumulates sub-pixel slow movement without dropping motion", () => {
    let rem = { x: 0, y: 0 };
    const r1 = computePointerStep(0.4, 0, 1.6, rem);
    expect(r1.dx).toBe(0);
    rem = r1.remainder;

    const r2 = computePointerStep(0.4, 0, 1.6, rem);
    expect(r2.dx).toBe(1);
    expect(r2.remainder.x).toBeGreaterThan(0);
  });

  it("accelerates fast flicks more than slow drags", () => {
    const slow = computePointerStep(4, 0, 1.6, { x: 0, y: 0 });
    const fast = computePointerStep(30, 0, 1.6, { x: 0, y: 0 });
    expect(fast.dx / 30).toBeGreaterThan(slow.dx / 4);
  });

  it("computes centroid and distance accurately", () => {
    const a = { x: 0, y: 0 };
    const b = { x: 6, y: 8 };
    expect(pointerDistance(a, b)).toBe(10);
    expect(pointerCentroid([a, b])).toEqual({ x: 3, y: 4 });
  });
});
