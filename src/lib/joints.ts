import { Vector3 } from "three";
import type { Part, Vec3 } from "../types";
import { FACES, partBounds, worldVertices } from "./geometry";

/** Faces this close (or sunk this far into each other) count as touching. */
const GAP = 1;
/** Smaller contact patches than this are corners brushing, not joints. */
const MIN_AREA = 150;
/** A screw or nail keeps at least this far from the edge of the contact patch, and at most `MAX_INSET`. */
const MIN_INSET = 10;
const MAX_INSET = 25;
/** Two rows of fasteners closer together than this become one row down the middle. */
const MIN_ROW_GAP = 15;

/**
 * - butt: the end of `a` meets the side of `b`.
 * - face: two sides lie against each other, e.g. a top on its rails.
 * - end: two ends meet, as in a mitred corner.
 */
export type JointKind = "butt" | "face" | "end";

export interface Joint {
  /** The two part ids, sorted, joined with `|`. */
  key: string;
  kind: JointKind;
  a: string;
  b: string;
  /** Contact patch, mm² and its two extents. */
  area: number;
  long: number;
  short: number;
  /** The part a screw driven square through the joint passes through first. */
  through: string;
  /** How much wood that screw crosses before it reaches the other part. */
  throughDepth: number;
  /** How deep the other part is behind the joint. */
  intoDepth: number;
  /**
   * Where a screw or nail driven square through the joint may go: slot 0 is the middle of
   * the contact patch, slots 1 to 4 its corners, set in from the edge. Each is the point
   * on the outside of `through` where the head ends up. A slot is null when the patch has
   * no room for it: a narrow patch has one row, and a slanted one may lack a corner.
   */
  spots: (Vec3 | null)[];
  /** Unit direction the fastener is driven in: from `through` into the other part. */
  drive: Vec3;
}

interface Face {
  points: Vector3[];
  normal: Vector3;
  centre: Vector3;
  end: boolean;
}

type Point = [number, number];

function facesOf(vertices: Vector3[]): Face[] {
  const faces: Face[] = [];
  FACES.forEach((indices, i) => {
    const points = indices.map((j) => vertices[j]);
    // Newell's method: still right when a mitre has squashed one edge to nothing.
    const normal = new Vector3();
    const centre = new Vector3();
    points.forEach((p, k) => {
      normal.add(new Vector3().crossVectors(p, points[(k + 1) % points.length]));
      centre.add(p);
    });
    if (normal.lengthSq() < 1) return;
    faces.push({ points, normal: normal.normalize(), centre: centre.divideScalar(points.length), end: i < 2 });
  });
  return faces;
}

/** Sutherland–Hodgman: `subject` clipped to the convex, counter-clockwise `clip`. */
function clipPolygon(subject: Point[], clip: Point[]): Point[] {
  let output = subject;
  for (let i = 0; i < clip.length && output.length; i++) {
    const [ax, ay] = clip[i];
    const [bx, by] = clip[(i + 1) % clip.length];
    const side = ([x, y]: Point) => (bx - ax) * (y - ay) - (by - ay) * (x - ax);
    const input = output;
    output = [];
    for (let k = 0; k < input.length; k++) {
      const current = input[k];
      const previous = input[(k + input.length - 1) % input.length];
      const sc = side(current);
      const sp = side(previous);
      if (sc >= 0 !== sp >= 0) {
        const t = sp / (sp - sc);
        output.push([previous[0] + (current[0] - previous[0]) * t, previous[1] + (current[1] - previous[1]) * t]);
      }
      if (sc >= 0) output.push(current);
    }
  }
  return output;
}

interface Contact {
  area: number;
  long: number;
  short: number;
  /** The fastener slots (see `Joint.spots`), as points on the contact plane. */
  spots: (Vector3 | null)[];
}

/** The middle and the four inset corners of a patch `[minU, maxU] × [minV, maxV]`, where they fall inside it. */
function slots(patch: Point[], minU: number, maxU: number, minV: number, maxV: number): (Point | null)[] {
  const du = maxU - minU;
  const dv = maxV - minV;
  const inset = Math.min(MAX_INSET, Math.max(MIN_INSET, Math.min(du, dv) / 4));
  const middle: Point = [(minU + maxU) / 2, (minV + maxV) / 2];
  // Along a side too short for two rows, the corners move onto the middle line.
  const ends = (min: number, max: number): [number, number] => {
    const gap = max - min - 2 * inset;
    return gap < MIN_ROW_GAP ? [(min + max) / 2, (min + max) / 2] : [min + inset, max - inset];
  };
  const [u0, u1] = ends(minU, maxU);
  const [v0, v1] = ends(minV, maxV);
  const corners: Point[] = [
    [u0, v0],
    [u1, v0],
    [u1, v1],
    [u0, v1],
  ];
  // Inside the patch means on the inner side of every edge, whichever way round it winds.
  const inside = ([x, y]: Point) => {
    let sign = 0;
    return patch.every(([ax, ay], k) => {
      const [bx, by] = patch[(k + 1) % patch.length];
      const side = (bx - ax) * (y - ay) - (by - ay) * (x - ax);
      if (Math.abs(side) < 1e-6) return true;
      if (sign === 0) sign = Math.sign(side);
      return Math.sign(side) === sign;
    });
  };
  const kept: Point[] = [middle];
  return [
    middle,
    ...corners.map((corner) => {
      if (!inside(corner) || kept.some((other) => Math.hypot(other[0] - corner[0], other[1] - corner[1]) < 1)) return null;
      kept.push(corner);
      return corner;
    }),
  ];
}

function contact(fa: Face, fb: Face): Contact | null {
  if (fa.normal.dot(fb.normal) > -0.9995) return null;
  if (Math.abs(fb.centre.clone().sub(fa.centre).dot(fa.normal)) > GAP) return null;

  // Measure the patch along the face's longest edge and across it.
  let u = new Vector3();
  fa.points.forEach((p, k) => {
    const edge = fa.points[(k + 1) % fa.points.length].clone().sub(p);
    if (edge.lengthSq() > u.lengthSq()) u = edge;
  });
  u.normalize();
  const v = new Vector3().crossVectors(fa.normal, u);
  const flat = (p: Vector3): Point => [p.dot(u), p.dot(v)];
  // Seen from outside `a`, the other face winds the wrong way round.
  const patch = clipPolygon(fa.points.map(flat), fb.points.map(flat).reverse());
  if (patch.length < 3) return null;

  let twice = 0;
  let minU = Infinity;
  let maxU = -Infinity;
  let minV = Infinity;
  let maxV = -Infinity;
  patch.forEach(([x, y], k) => {
    const [nx, ny] = patch[(k + 1) % patch.length];
    twice += x * ny - nx * y;
    minU = Math.min(minU, x);
    maxU = Math.max(maxU, x);
    minV = Math.min(minV, y);
    maxV = Math.max(maxV, y);
  });
  const area = Math.abs(twice) / 2;
  if (area < MIN_AREA) return null;
  const du = maxU - minU;
  const dv = maxV - minV;
  // Back from the face's flat coordinates to the model: u and v span the face, the normal gives its height.
  const height = fa.centre.dot(fa.normal);
  const lift = (point: Point | null) =>
    point && new Vector3().addScaledVector(u, point[0]).addScaledVector(v, point[1]).addScaledVector(fa.normal, height);
  return { area, long: Math.max(du, dv), short: Math.min(du, dv), spots: slots(patch, minU, maxU, minV, maxV).map(lift) };
}

function depthAlong(vertices: Vector3[], normal: Vector3): number {
  let min = Infinity;
  let max = -Infinity;
  for (const p of vertices) {
    const d = p.dot(normal);
    min = Math.min(min, d);
    max = Math.max(max, d);
  }
  return Math.round((max - min) * 10) / 10;
}

export function jointKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

/** Every pair of parts that touch face to face, with the biggest contact patch of each pair. */
export function findJoints(parts: Part[]): Joint[] {
  const shapes = parts.map((part) => {
    const vertices = worldVertices(part);
    return { part, vertices, faces: facesOf(vertices), bounds: partBounds(part) };
  });
  const joints: Joint[] = [];

  for (let i = 0; i < shapes.length; i++) {
    for (let j = i + 1; j < shapes.length; j++) {
      const A = shapes[i];
      const B = shapes[j];
      if ([0, 1, 2].some((k) => A.bounds.min[k] > B.bounds.max[k] + GAP || B.bounds.min[k] > A.bounds.max[k] + GAP)) continue;

      let best: ({ fa: Face; fb: Face } & Contact) | null = null;
      for (const fa of A.faces) {
        for (const fb of B.faces) {
          const hit = contact(fa, fb);
          if (hit && (!best || hit.area > best.area)) best = { fa, fb, ...hit };
        }
      }
      if (!best) continue;

      const depthA = depthAlong(A.vertices, best.fa.normal);
      const depthB = depthAlong(B.vertices, best.fa.normal);
      const base = { key: jointKey(A.part.id, B.part.id), area: best.area, long: best.long, short: best.short };
      const hit = best;
      const from = (first: typeof A, second: typeof A, kind: JointKind, through: typeof A): Joint => {
        // The face's normal points out of A, so a fastener through A goes along it and one through B against it.
        const drive = hit.fa.normal.clone().multiplyScalar(through === A ? 1 : -1);
        const throughDepth = through === A ? depthA : depthB;
        const tidy = (p: Vector3): Vec3 => [Math.round(p.x * 10) / 10, Math.round(p.y * 10) / 10, Math.round(p.z * 10) / 10];
        return {
          ...base,
          kind,
          a: first.part.id,
          b: second.part.id,
          through: through.part.id,
          throughDepth,
          intoDepth: through === A ? depthB : depthA,
          // The head sits on the far side of the part the fastener goes through.
          spots: hit.spots.map((p) => p && tidy(p.clone().addScaledVector(drive, -throughDepth))),
          // `+ 0` turns a negative zero into a plain one.
          drive: drive.toArray().map((n) => Math.round(n * 1e6) / 1e6 + 0) as Vec3,
        };
      };

      // Through the thinner part. When they are as thick as each other, through the upper one:
      // a screw is driven from above, not from underneath.
      const thinner = depthA < depthB || (depthA === depthB && best.fa.normal.y <= 0.001) ? A : B;
      if (best.fa.end && best.fb.end) joints.push(from(A, B, "end", thinner));
      else if (best.fa.end) joints.push(from(A, B, "butt", B));
      else if (best.fb.end) joints.push(from(B, A, "butt", A));
      else joints.push(from(A, B, "face", thinner));
    }
  }
  return joints;
}
