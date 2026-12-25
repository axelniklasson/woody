import { Vector3 } from "three";
import type { Part } from "../types";
import { FACES, partBounds, worldVertices } from "./geometry";

/** Faces this close (or sunk this far into each other) count as touching. */
const GAP = 1;
/** Smaller contact patches than this are corners brushing, not joints. */
const MIN_AREA = 150;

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

function contact(fa: Face, fb: Face): { area: number; long: number; short: number } | null {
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
  return { area, long: Math.max(du, dv), short: Math.min(du, dv) };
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

      let best: { fa: Face; fb: Face; area: number; long: number; short: number } | null = null;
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
      const from = (first: typeof A, second: typeof A, kind: JointKind, through: typeof A): Joint => ({
        ...base,
        kind,
        a: first.part.id,
        b: second.part.id,
        through: through.part.id,
        throughDepth: through === A ? depthA : depthB,
        intoDepth: through === A ? depthB : depthA,
      });

      if (best.fa.end && best.fb.end) joints.push(from(A, B, "end", depthA <= depthB ? A : B));
      else if (best.fa.end) joints.push(from(A, B, "butt", B));
      else if (best.fb.end) joints.push(from(B, A, "butt", A));
      else joints.push(from(A, B, "face", depthA <= depthB ? A : B));
    }
  }
  return joints;
}
