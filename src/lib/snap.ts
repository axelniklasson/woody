import type { Part, Vec3 } from "../types";
import { partBounds, type Box3Like } from "./geometry";

export interface SnapResult {
  position: Vec3;
  /** Per axis, the world coordinate of the plane the part snapped to. */
  guides: (number | null)[];
}

/**
 * Snap a part being dragged. On each free axis, a face of the part's bounding
 * box sticks to a face of another part (or the floor) when within `threshold`;
 * otherwise the part's low edge lands on the grid.
 */
export function snapPosition(
  moving: Part,
  others: Part[],
  axes: number[],
  threshold: number,
  grid: number,
): SnapResult {
  const box = partBounds(moving);
  const targets = others.map(partBounds);
  const position: Vec3 = [...moving.position];
  const guides: (number | null)[] = [null, null, null];

  for (const axis of axes) {
    const near = targets.filter((t) => nearOnOtherAxes(box, t, axis, threshold * 4));
    let best: { delta: number; at: number } | null = null;
    const consider = (edge: number, at: number) => {
      const delta = at - edge;
      if (Math.abs(delta) <= threshold && (!best || Math.abs(delta) < Math.abs(best.delta))) {
        best = { delta, at };
      }
    };
    for (const t of near) {
      for (const at of [t.min[axis], t.max[axis]]) {
        consider(box.min[axis], at);
        consider(box.max[axis], at);
      }
    }
    if (axis === 1) consider(box.min[1], 0);

    const snapped = best as { delta: number; at: number } | null;
    if (snapped) {
      position[axis] += snapped.delta;
      guides[axis] = snapped.at;
    } else if (grid > 0) {
      const edge = box.min[axis];
      position[axis] += Math.round(edge / grid) * grid - edge;
    }
  }
  return { position, guides };
}

/** Only snap to parts that are close by in the directions we are not snapping. */
function nearOnOtherAxes(a: Box3Like, b: Box3Like, axis: number, margin: number): boolean {
  for (let i = 0; i < 3; i++) {
    if (i === axis) continue;
    if (a.max[i] < b.min[i] - margin || b.max[i] < a.min[i] - margin) return false;
  }
  return true;
}
