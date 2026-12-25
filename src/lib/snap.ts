import type { Part, Vec3 } from "../types";
import { partBounds, type Box3Like } from "./geometry";

/** A line to draw while dragging: the dragged part is lined up with another along it. */
export interface SnapGuide {
  axis: number;
  /** World coordinate, on `axis`, of the plane both parts share. */
  at: number;
  from: Vec3;
  to: Vec3;
}

export interface SnapResult {
  position: Vec3;
  guides: SnapGuide[];
}

const centre = (box: Box3Like, axis: number) => (box.min[axis] + box.max[axis]) / 2;

/**
 * Snap a part being dragged, the way a design tool does. On each free axis the
 * part's faces stick to the faces of every other part, and its middle to their
 * middles, when within `threshold`: so it butts against a neighbour, or sits
 * flush, level or centred with a part across the room. The floor counts too.
 * With nothing to line up with, the part's low edge lands on the grid.
 */
export function snapPosition(moving: Part, others: Part[], axes: number[], threshold: number, grid: number): SnapResult {
  const box = partBounds(moving);
  const targets = others.map(partBounds);
  const position: Vec3 = [...moving.position];
  const shifts: { axis: number; at: number }[] = [];

  for (const axis of axes) {
    let best: { delta: number; at: number; near: boolean } | null = null;
    const consider = (edge: number, at: number, near: boolean) => {
      const delta = at - edge;
      const size = Math.abs(delta);
      if (size > threshold) return;
      // A neighbour wins a tie against a part far away.
      if (!best || size < Math.abs(best.delta) - 1e-6 || (near && !best.near && size <= Math.abs(best.delta) + 1e-6)) best = { delta, at, near };
    };
    for (const t of targets) {
      const near = nearOnOtherAxes(box, t, axis, threshold * 4);
      for (const at of [t.min[axis], t.max[axis]]) {
        consider(box.min[axis], at, near);
        consider(box.max[axis], at, near);
      }
      consider(centre(box, axis), centre(t, axis), near);
    }
    if (axis === 1) consider(box.min[1], 0, true);

    const snapped = best as { delta: number; at: number } | null;
    if (snapped) {
      position[axis] += snapped.delta;
      shifts.push({ axis, at: snapped.at });
    } else if (grid > 0) {
      const edge = box.min[axis];
      position[axis] += Math.round(edge / grid) * grid - edge;
    }
  }

  // Where the part ends up, for drawing a line to everything it now lines up with.
  const moved: Box3Like = {
    min: box.min.map((v, i) => v + position[i] - moving.position[i]) as Vec3,
    max: box.max.map((v, i) => v + position[i] - moving.position[i]) as Vec3,
  };
  const guides: SnapGuide[] = [];
  for (const { axis, at } of shifts) {
    const point = (b: Box3Like): Vec3 => [0, 1, 2].map((i) => (i === axis ? at : centre(b, i))) as Vec3;
    const lined = targets.filter((t) => [t.min[axis], t.max[axis], centre(t, axis)].some((v) => Math.abs(v - at) < 0.01));
    const guide = nearestGuide(axis, at, point(moved), lined.map(point));
    if (guide) guides.push(guide);
  }
  return { position, guides };
}

/** One line per axis, to the closest of the parts lined up with: several fanning out across the scene only confuse. */
function nearestGuide(axis: number, at: number, from: Vec3, ends: Vec3[]): SnapGuide | null {
  const distance = (p: Vec3) => Math.hypot(p[0] - from[0], p[1] - from[1], p[2] - from[2]);
  const to = ends.filter((p) => distance(p) > 1).sort((a, b) => distance(a) - distance(b))[0];
  return to ? { axis, at, from, to } : null;
}

export interface StretchResult {
  distance: number;
  snapped: boolean;
  guides: SnapGuide[];
}

/**
 * Snap the face of a part being stretched. The face started at `origin` and has
 * been pulled `distance` along the unit vector `dir`; when that runs along a
 * world axis the face sticks to the faces of other parts (and the floor), so a
 * rail can be pulled out until it is flush with the leg behind it.
 */
export function snapStretch(origin: Vec3, dir: Vec3, distance: number, others: Part[], threshold: number): StretchResult {
  const axis = dir.findIndex((v) => Math.abs(v) > 0.999);
  if (axis < 0) return { distance, snapped: false, guides: [] };
  const targets = others.map(partBounds);
  const value = origin[axis] + dir[axis] * distance;
  let best: number | null = null;
  const consider = (at: number) => {
    if (Math.abs(at - value) <= threshold && (best === null || Math.abs(at - value) < Math.abs(best - value))) best = at;
  };
  for (const t of targets) {
    consider(t.min[axis]);
    consider(t.max[axis]);
  }
  if (axis === 1) consider(0);
  const at = best as number | null;
  if (at === null) return { distance, snapped: false, guides: [] };

  const snapped = (at - origin[axis]) / dir[axis];
  const from = origin.map((v, i) => v + dir[i] * snapped) as Vec3;
  const lined = targets.filter((t) => [t.min[axis], t.max[axis]].some((v) => Math.abs(v - at) < 0.01));
  const guide = nearestGuide(axis, at, from, lined.map((t) => [0, 1, 2].map((i) => (i === axis ? at : centre(t, i))) as Vec3));
  return { distance: snapped, snapped: true, guides: guide ? [guide] : [] };
}

/** Whether two parts are close by in the directions we are not snapping. */
function nearOnOtherAxes(a: Box3Like, b: Box3Like, axis: number, margin: number): boolean {
  for (let i = 0; i < 3; i++) {
    if (i === axis) continue;
    if (a.max[i] < b.min[i] - margin || b.max[i] < a.min[i] - margin) return false;
  }
  return true;
}
