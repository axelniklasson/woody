import { Euler, Matrix4, Quaternion, Vector3 } from "three";
import type { EndCut, Part, Vec3 } from "../types";

const RAD = Math.PI / 180;
export const MAX_CUT_ANGLE = 75;

export interface Box3Like {
  min: Vec3;
  max: Vec3;
}

/**
 * How far the cut face sits back from the square end at a given corner of the
 * cross-section. Zero at the long point. Matches a compound mitre saw: the
 * table is turned by `miter`, then the blade tilted by `bevel`.
 */
export function cutSetback(cut: EndCut, y: number, z: number, width: number, thickness: number): number {
  const m = cut.miter * RAD;
  const b = cut.bevel * RAD;
  const dz = cut.miter >= 0 ? width / 2 - z : z + width / 2;
  const dy = cut.bevel >= 0 ? thickness / 2 - y : y + thickness / 2;
  return Math.tan(Math.abs(m)) * dz + (Math.tan(Math.abs(b)) / Math.cos(m)) * dy;
}

/** Largest setback of a cut, i.e. long point to short point along the length. */
export function cutDepth(cut: EndCut, width: number, thickness: number): number {
  const m = Math.abs(cut.miter) * RAD;
  const b = Math.abs(cut.bevel) * RAD;
  return Math.tan(m) * width + (Math.tan(b) / Math.cos(m)) * thickness;
}

/** True when the two end cuts would meet or cross somewhere along the board. */
export function cutsCollide(part: Part): boolean {
  return localVertices(part, false).some((_, i, v) => i < 4 && v[i + 4][0] - v[i][0] < 1);
}

/**
 * The 8 corners in local space. Index = end * 4 + corner, where end 0 is the
 * start (−X) and corner order is (−y,−z), (−y,+z), (+y,+z), (+y,−z).
 */
export function localVertices(part: Part, clamp = true): Vec3[] {
  const { length: L, width: W, thickness: T } = part;
  const corners: [number, number][] = [
    [-T / 2, -W / 2],
    [-T / 2, W / 2],
    [T / 2, W / 2],
    [T / 2, -W / 2],
  ];
  const start: Vec3[] = [];
  const end: Vec3[] = [];
  for (const [y, z] of corners) {
    let x0 = -L / 2 + cutSetback(part.startCut, y, z, W, T);
    let x1 = L / 2 - cutSetback(part.endCut, y, z, W, T);
    if (clamp && x1 - x0 < 0.5) {
      const mid = (x0 + x1) / 2;
      x0 = mid - 0.25;
      x1 = mid + 0.25;
    }
    start.push([x0, y, z]);
    end.push([x1, y, z]);
  }
  return [...start, ...end];
}

/** Quads (counter-clockwise seen from outside) over `localVertices` indices. */
export const FACES: [number, number, number, number][] = [
  [0, 1, 2, 3], // start end
  [4, 7, 6, 5], // end end
  [0, 4, 5, 1], // bottom (−y)
  [3, 2, 6, 7], // top (+y)
  [0, 3, 7, 4], // −z side
  [1, 5, 6, 2], // +z side
];

/** Non-indexed triangle soup with flat normals, ready for a BufferGeometry. */
export function buildMeshData(part: Part): { positions: Float32Array; normals: Float32Array } {
  const v = localVertices(part);
  const positions: number[] = [];
  const normals: number[] = [];
  const a = new Vector3();
  const b = new Vector3();
  const c = new Vector3();
  const n = new Vector3();
  for (const [i0, i1, i2, i3] of FACES) {
    a.fromArray(v[i0]);
    b.fromArray(v[i1]);
    c.fromArray(v[i2]);
    n.copy(b).sub(a).cross(c.clone().sub(a)).normalize();
    for (const i of [i0, i1, i2, i0, i2, i3]) {
      positions.push(...v[i]);
      normals.push(n.x, n.y, n.z);
    }
  }
  return { positions: new Float32Array(positions), normals: new Float32Array(normals) };
}

/** The 12 edges as a flat list of segment endpoints, for outlines. */
export function buildEdgeData(part: Part): Float32Array {
  const v = localVertices(part);
  const out: number[] = [];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    out.push(...v[i], ...v[j]);
    out.push(...v[i + 4], ...v[j + 4]);
    out.push(...v[i], ...v[i + 4]);
  }
  return new Float32Array(out);
}

export function partMatrix(part: Pick<Part, "position" | "rotation">): Matrix4 {
  const q = new Quaternion().setFromEuler(
    new Euler(part.rotation[0] * RAD, part.rotation[1] * RAD, part.rotation[2] * RAD, "XYZ"),
  );
  return new Matrix4().compose(new Vector3(...part.position), q, new Vector3(1, 1, 1));
}

export function worldVertices(part: Part): Vector3[] {
  const m = partMatrix(part);
  return localVertices(part).map((p) => new Vector3(...p).applyMatrix4(m));
}

/** Unit world-space directions of the part's length, thickness and width. */
export function worldAxes(part: Part): [Vector3, Vector3, Vector3] {
  const m = partMatrix(part);
  const x = new Vector3();
  const y = new Vector3();
  const z = new Vector3();
  m.extractBasis(x, y, z);
  return [x, y, z];
}

export function boundsOf(points: Vector3[]): Box3Like {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of points) {
    min[0] = Math.min(min[0], p.x);
    min[1] = Math.min(min[1], p.y);
    min[2] = Math.min(min[2], p.z);
    max[0] = Math.max(max[0], p.x);
    max[1] = Math.max(max[1], p.y);
    max[2] = Math.max(max[2], p.z);
  }
  return { min, max };
}

export function partBounds(part: Part): Box3Like {
  return boundsOf(worldVertices(part));
}

export function projectBounds(parts: Part[]): Box3Like | null {
  if (parts.length === 0) return null;
  return boundsOf(parts.flatMap(worldVertices));
}

/** Rotate a part by `degrees` about a world axis, keeping its centre in place. */
export function rotateAboutWorldAxis(rotation: Vec3, axis: 0 | 1 | 2, degrees: number): Vec3 {
  const current = new Quaternion().setFromEuler(
    new Euler(rotation[0] * RAD, rotation[1] * RAD, rotation[2] * RAD, "XYZ"),
  );
  const dir = new Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
  const turn = new Quaternion().setFromAxisAngle(dir, degrees * RAD);
  const e = new Euler().setFromQuaternion(turn.multiply(current), "XYZ");
  return [e.x, e.y, e.z].map((r) => cleanAngle(r / RAD)) as Vec3;
}

/** Rotate a part by `degrees` about one of its own axes (0 = along its length), keeping its centre in place. */
export function rotateAboutOwnAxis(rotation: Vec3, axis: 0 | 1 | 2, degrees: number): Vec3 {
  const current = new Quaternion().setFromEuler(
    new Euler(rotation[0] * RAD, rotation[1] * RAD, rotation[2] * RAD, "XYZ"),
  );
  const dir = new Vector3(axis === 0 ? 1 : 0, axis === 1 ? 1 : 0, axis === 2 ? 1 : 0);
  const turn = new Quaternion().setFromAxisAngle(dir, degrees * RAD);
  const e = new Euler().setFromQuaternion(current.multiply(turn), "XYZ");
  return [e.x, e.y, e.z].map((r) => cleanAngle(r / RAD)) as Vec3;
}

function cleanAngle(deg: number): number {
  const r = Math.round(deg * 100) / 100;
  return Object.is(r, -0) ? 0 : r;
}

export function round(value: number, step = 0.1): number {
  const r = Math.round(value / step) * step;
  return Math.round(r * 1000) / 1000;
}
