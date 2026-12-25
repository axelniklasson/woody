import { Vector3 } from "three";
import type { Part } from "../types";
import { FACES, worldVertices } from "./geometry";

/** Parts may touch; they only count as overlapping past this depth. */
const TOLERANCE = 0.5;

const EDGE_PAIRS: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 0],
  [4, 5], [5, 6], [6, 7], [7, 4],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

interface Hull {
  verts: Vector3[];
  normals: Vector3[];
  edges: Vector3[];
  min: Vector3;
  max: Vector3;
}

function hullOf(part: Part): Hull {
  const verts = worldVertices(part);
  const normals = FACES.map(([a, b, c]) =>
    new Vector3().subVectors(verts[b], verts[a]).cross(new Vector3().subVectors(verts[c], verts[a])).normalize(),
  );
  const edges: Vector3[] = [];
  for (const [a, b] of EDGE_PAIRS) {
    const d = new Vector3().subVectors(verts[b], verts[a]);
    if (d.lengthSq() < 1e-6) continue;
    d.normalize();
    if (!edges.some((e) => Math.abs(e.dot(d)) > 0.9999)) edges.push(d);
  }
  const min = new Vector3(Infinity, Infinity, Infinity);
  const max = new Vector3(-Infinity, -Infinity, -Infinity);
  for (const v of verts) {
    min.min(v);
    max.max(v);
  }
  return { verts, normals, edges, min, max };
}

function overlapOnAxis(a: Hull, b: Hull, axis: Vector3): number {
  let aMin = Infinity, aMax = -Infinity, bMin = Infinity, bMax = -Infinity;
  for (const v of a.verts) {
    const d = v.dot(axis);
    aMin = Math.min(aMin, d);
    aMax = Math.max(aMax, d);
  }
  for (const v of b.verts) {
    const d = v.dot(axis);
    bMin = Math.min(bMin, d);
    bMax = Math.max(bMax, d);
  }
  return Math.min(aMax, bMax) - Math.max(aMin, bMin);
}

/** Penetration depth between two convex boards; ≤ 0 when they are apart. */
function penetration(a: Hull, b: Hull): number {
  if (
    a.max.x < b.min.x || b.max.x < a.min.x ||
    a.max.y < b.min.y || b.max.y < a.min.y ||
    a.max.z < b.min.z || b.max.z < a.min.z
  ) {
    return 0;
  }
  let depth = Infinity;
  const test = (axis: Vector3) => {
    depth = Math.min(depth, overlapOnAxis(a, b, axis));
    return depth > TOLERANCE;
  };
  for (const n of a.normals) if (!test(n)) return depth;
  for (const n of b.normals) if (!test(n)) return depth;
  const axis = new Vector3();
  for (const ea of a.edges) {
    for (const eb of b.edges) {
      axis.crossVectors(ea, eb);
      if (axis.lengthSq() < 1e-8) continue;
      axis.normalize();
      if (!test(axis)) return depth;
    }
  }
  return depth;
}

/** Ids of every part that cuts into another part. */
export function findOverlaps(parts: Part[]): Set<string> {
  const hulls = parts.map(hullOf);
  const hit = new Set<string>();
  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      if (penetration(hulls[i], hulls[j]) > TOLERANCE) {
        hit.add(parts[i].id);
        hit.add(parts[j].id);
      }
    }
  }
  return hit;
}
