import { Euler, Matrix4, Vector3 } from "three";
import type { EndCut, Part, Stock, Vec3 } from "../types";
import { t } from "../i18n";
import { inLayers, makePart, type Built } from "./stock";

/**
 * Timber-framed buildings, generated from a few measurements: stud walls, floor
 * frames, pitched roofs, and the sheds, garages and saunas made of them. Everything
 * is centred on the origin with its length along X and stands on the floor at y = 0,
 * and comes sorted into layers (floor, each wall, roof) that can be hidden one by one.
 */

const RAD = Math.PI / 180;
const X: Vec3 = [1, 0, 0];
const Y: Vec3 = [0, 1, 0];
const Z: Vec3 = [0, 0, 1];
const SQUARE: EndCut = { miter: 0, bevel: 0 };
/** Battens across the rafters are about this far apart. */
const BATTEN_SPACING = 600;
/** Posts stand no further apart than this. */
export const POST_SPAN = 2400;

const plus = (a: Vec3, b: Vec3, scale = 1): Vec3 => [a[0] + b[0] * scale, a[1] + b[1] * scale, a[2] + b[2] * scale];
const neg = (a: Vec3): Vec3 => [-a[0], -a[1], -a[2]];
const tidy = (n: number) => Math.round(n * 10) / 10 + 0;

/** The rotation that lays a part's length along `along` and its width along `across`. */
function turn(along: Vec3, across: Vec3): Vec3 {
  const x = new Vector3(...along).normalize();
  const z = new Vector3(...across).normalize();
  const y = new Vector3().crossVectors(z, x);
  const angles = new Euler().setFromRotationMatrix(new Matrix4().makeBasis(x, y, z), "XYZ");
  return [angles.x, angles.y, angles.z].map((angle) => Math.round((angle / RAD) * 1000) / 1000 + 0) as Vec3;
}

/** A length of timber with its middle at `centre`. */
function member(stock: Stock, name: string, centre: Vec3, along: Vec3, across: Vec3, length: number, cuts: { start?: EndCut; end?: EndCut } = {}): Part {
  return makePart(stock, {
    name,
    length: tidy(length),
    position: centre.map(tidy) as Vec3,
    rotation: turn(along, across),
    startCut: cuts.start ?? SQUARE,
    endCut: cuts.end ?? SQUARE,
  });
}

/**
 * Square-cut timber from one point to another. A run longer than the stock comes in
 * is made of lengths end to end: equal ones, or, given `supports` (distances from
 * `from` to what carries it), as long as the stock allows with every joint on a support.
 */
function run(stock: Stock, name: string, from: Vec3, to: Vec3, across: Vec3, supports?: number[]): Part[] {
  const span: Vec3 = [to[0] - from[0], to[1] - from[1], to[2] - from[2]];
  const length = Math.hypot(...span);
  if (length < 1) return [];
  const longest = Math.max(...stock.lengths);
  const cuts = [0];
  if (supports) {
    for (let at = 0; length - at > longest; ) {
      const next = Math.max(...supports.filter((support) => support > at + 1 && support <= at + longest));
      at = Number.isFinite(next) ? next : at + longest;
      cuts.push(at);
    }
  } else {
    const pieces = Math.ceil(length / longest);
    for (let i = 1; i < pieces; i++) cuts.push((i * length) / pieces);
  }
  cuts.push(length);
  return cuts.slice(1).map((cut, i) => member(stock, name, plus(from, span, (cuts[i] + cut) / 2 / length), span, across, cut - cuts[i]));
}

/** Evenly spaced positions from `-reach` to `reach`, no further apart than `spacing`. */
export function spread(reach: number, spacing: number): number[] {
  const count = Math.max(2, Math.ceil((2 * reach) / spacing) + 1);
  return Array.from({ length: count }, (_, i) => -reach + (i * 2 * reach) / (count - 1));
}

interface Opening {
  /** Where its middle is, along the wall from the wall's middle. */
  centre: number;
  width: number;
  height: number;
}

interface WallSpec {
  stock: Stock;
  /** Stands on edge over the opening, flush with the outside; without it the header lies flat. */
  headerStock?: Stock;
  /** Middle of the wall's foot, on its centre line. */
  base: Vec3;
  along: Vec3;
  /** Points outdoors. */
  out: Vec3;
  length: number;
  /** Floor to the top of the top plate. */
  height: number;
  /** Centre to centre between studs. */
  spacing: number;
  opening?: Opening | null;
  /** Where rafters and the like bear on the top plate, along the wall from its middle: each gets a stud under it. */
  loads?: number[];
}

/**
 * A stud wall: plates top and bottom with studs between them, one under every load.
 * A door is framed the way a carpenter does it: a header across, resting on a short
 * stud each side, with a full-height stud outside each of those.
 */
function wall(o: WallSpec): Part[] {
  const thick = o.stock.thickness;
  const half = o.length / 2;
  const at = (u: number, y: number, v = 0): Vec3 => plus(plus(plus(o.base, o.along, u), Y, y), o.out, v);
  const plate = (name: string, from: number, to: number, y: number) => run(o.stock, name, at(from, y), at(to, y), o.out);
  const stud = (name: string, u: number, from: number, to: number) => (to - from < 60 ? [] : [member(o.stock, name, at(u, (from + to) / 2), Y, o.out, to - from)]);
  const parts: Part[] = [];

  const headerHeight = o.headerStock ? o.headerStock.width : thick;
  // The clear opening; three studs' room is kept at each end of the wall.
  const door = o.opening
    ? {
        from: Math.max(-half + 3 * thick, o.opening.centre - o.opening.width / 2),
        to: Math.min(half - 3 * thick, o.opening.centre + o.opening.width / 2),
        top: Math.min(o.opening.height, o.height - thick - headerHeight),
      }
    : null;

  if (door) {
    parts.push(...plate(t("Bottom plate"), -half, door.from, thick / 2), ...plate(t("Bottom plate"), door.to, half, thick / 2));
  } else {
    parts.push(...plate(t("Bottom plate"), -half, half, thick / 2));
  }
  const top = plate(t("Top plate"), -half, half, o.height - thick / 2);
  parts.push(...top);
  // Where two lengths of top plate meet, a stud goes under the joint.
  const joints = top.slice(1).map((_, i) => -half + ((i + 1) * o.length) / top.length);

  const full: number[] = [];
  const short: number[] = [];
  const clear = (taken: number[], u: number) => taken.every((other) => Math.abs(other - u) >= thick);
  const place = (u: number) => {
    if (!door || u <= door.from - 2 * thick || u >= door.to + 2 * thick) {
      if (!clear(full, u)) return;
      full.push(u);
      parts.push(...stud(t("Stud"), u, thick, o.height - thick));
    } else if (u >= door.from - thick / 2 && u <= door.to + thick / 2) {
      // Over the door the studs carry on as short ones, from the header up.
      const within = Math.min(door.to + thick / 2, Math.max(door.from - thick / 2, u));
      if (!clear(short, within)) return;
      short.push(within);
      parts.push(...stud(t("Cripple stud"), within, door.top + headerHeight, o.height - thick));
    }
  };

  const ends = [-half + thick / 2, half - thick / 2];
  ends.forEach(place);
  if (door) {
    for (const [edge, side] of [[door.from, -1], [door.to, 1]] as const) {
      place(edge + side * 1.5 * thick);
      parts.push(...stud(t("Jack stud"), edge + (side * thick) / 2, thick, door.top));
    }
    const span: [number, number] = [door.from - thick, door.to + thick];
    if (o.headerStock) {
      const flush = (o.stock.width - o.headerStock.thickness) / 2;
      parts.push(...run(o.headerStock, t("Header"), at(span[0], door.top + headerHeight / 2, flush), at(span[1], door.top + headerHeight / 2, flush), Y));
    } else {
      parts.push(...plate(t("Header"), span[0], span[1], door.top + thick / 2));
    }
  }
  for (let u = ends[0] + o.spacing; u < ends[1] - thick - 100; u += o.spacing) place(u);
  [...(o.loads ?? []), ...joints].forEach(place);
  return parts;
}

interface RakeSpec {
  stock: Stock;
  /** The end wall they stand on: its centre line, and which way is outdoors (along X). */
  x: number;
  out: Vec3;
  /** Top of that wall. */
  from: number;
  /** Where the studs stand, along Z. */
  at: number[];
  pitch: number;
  /** Height of the rafters' underside at a Z position, and which way the roof rises there. */
  underside: (z: number) => number;
  rising: (z: number) => 1 | -1;
}

/** Short studs from an end wall up to the sloping rafter, their tops cut to the pitch. */
function rakeStuds(o: RakeSpec): Part[] {
  const thick = o.stock.thickness;
  const drop = thick * Math.tan(o.pitch * RAD);
  const parts: Part[] = [];
  for (const z of o.at) {
    const rising = o.rising(z);
    // Measured on the long side, the one nearer the ridge.
    const length = o.underside(z + (rising * thick) / 2) - o.from;
    if (length - drop < 100) continue;
    // The part's thickness runs along Z, the same way round as `out` points along X.
    const bevel = o.pitch * rising * Math.sign(o.out[0]);
    parts.push(member(o.stock, t("Gable stud"), [o.x, o.from + length / 2, z], Y, o.out, length, { end: { miter: 0, bevel } }));
  }
  return parts;
}

interface FloorSpec {
  stock: Stock;
  /** Sheets laid on the joists; leave out for a bare frame. */
  panelStock: Stock | null;
  length: number;
  depth: number;
  spacing: number;
}

/** A floor frame on the ground: a rim all round, joists across, and sheets on top. Returns its parts and how high the floor is. */
function floor(o: FloorSpec): { parts: Part[]; top: number } {
  const thick = o.stock.thickness;
  const y = o.stock.width / 2;
  const parts: Part[] = [];
  for (const side of [-1, 1]) {
    const z = side * (o.depth / 2 - thick / 2);
    parts.push(...run(o.stock, t("Rim joist"), [-o.length / 2, y, z], [o.length / 2, y, z], Y));
  }
  const reach = o.length / 2 - thick / 2;
  for (const x of spread(reach, o.spacing)) {
    const name = Math.abs(Math.abs(x) - reach) < 1 ? t("Rim joist") : t("Joist");
    parts.push(...run(o.stock, name, [x, y, -(o.depth / 2 - thick)], [x, y, o.depth / 2 - thick], Y));
  }
  let top = o.stock.width;
  if (o.panelStock) {
    const sheet = o.panelStock;
    // As few sheets as cover the floor, all the same size.
    const along = Math.ceil(o.length / Math.max(...sheet.lengths));
    const across = Math.ceil(o.depth / sheet.width);
    for (let i = 0; i < along; i++) {
      for (let k = 0; k < across; k++) {
        parts.push(
          makePart(sheet, {
            name: t("Floor panel"),
            length: tidy(o.length / along),
            width: tidy(o.depth / across),
            position: [tidy(-o.length / 2 + ((i + 0.5) * o.length) / along), tidy(top + sheet.thickness / 2), tidy(-o.depth / 2 + ((k + 0.5) * o.depth) / across)],
          }),
        );
      }
    }
    top += sheet.thickness;
  }
  return { parts, top };
}

/** Where a rafter's underside rests: the top corner of a wall plate or beam. */
interface Bearing {
  y: number;
  z: number;
}

interface SlopeSpec {
  rafterStock: Stock;
  /** Battens nailed across the rafters; leave out for bare rafters. */
  battenStock: Stock | null;
  /** How far the roof runs along X; rafters stand within it. */
  length: number;
  /** Centre to centre between rafters. */
  spacing: number;
  /** A point the underside passes through, the pitch in degrees, and which way is up the slope (+1 towards +Z). */
  through: Bearing;
  pitch: number;
  up: 1 | -1;
  /** Where the plumb-cut ends are, as Z positions: the eave, and the top end. */
  eave: number;
  head: number;
  /** How far the battens run past the last rafter at each end. */
  rake: number;
}

/** Where the rafters stand along the roof: one flush with each end and the rest evenly between. */
function rafterPositions(o: { rafterStock: Stock; length: number; spacing: number }): number[] {
  return spread(o.length / 2 - o.rafterStock.thickness / 2, o.spacing);
}

/**
 * One roof slope: rafters on edge with both ends cut plumb, and battens across them.
 * Returns the parts with the height of the middle of the rafters' top end, for a ridge board to meet.
 */
function slope(o: SlopeSpec): { parts: Part[]; headHeight: number } {
  const angle = o.pitch * RAD;
  const tan = Math.tan(angle);
  const deep = o.rafterStock.width;
  const along: Vec3 = [0, Math.sin(angle), o.up * Math.cos(angle)];
  const above: Vec3 = [0, Math.cos(angle), -o.up * Math.sin(angle)];
  const underside = (z: number) => o.through.y + o.up * (z - o.through.z) * tan;
  // Along the underside from the eave's plumb cut to the top one; the top edge is as long, set further up the slope.
  const edge = Math.abs(o.head - o.eave) / Math.cos(angle);
  const length = edge + deep * tan;
  const parts: Part[] = [];
  const rafters = rafterPositions(o);
  for (const x of rafters) {
    const foot: Vec3 = [x, underside(o.eave), o.eave];
    parts.push(
      member(o.rafterStock, t("Rafter"), plus(plus(foot, along, length / 2), above, deep / 2), along, above, length, {
        start: { miter: -o.pitch, bevel: 0 },
        end: { miter: o.pitch, bevel: 0 },
      }),
    );
  }
  if (o.battenStock) {
    const batten = o.battenStock;
    // The first batten sits at the eave, the last just short of the top.
    const first = batten.width / 2;
    const last = edge - batten.width / 2 - 30;
    const rows = Math.max(2, Math.ceil((last - first) / BATTEN_SPACING) + 1);
    const start = plus(plus([0, underside(o.eave), o.eave], above, deep), along, deep * tan);
    for (let i = 0; i < rows; i++) {
      const centre = plus(plus(start, along, first + (i * (last - first)) / (rows - 1)), above, batten.thickness / 2);
      // Lengths of batten meet on a rafter.
      const reach = o.length / 2 + o.rake;
      parts.push(...run(batten, t("Batten"), plus(centre, X, -reach), plus(centre, X, reach), along, rafters.map((x) => x + reach)));
    }
  }
  return { parts, headHeight: underside(o.head) + deep / Math.cos(angle) / 2 };
}

interface RoofSpec {
  rafterStock: Stock;
  battenStock: Stock | null;
  length: number;
  spacing: number;
  pitch: number;
  overhang: number;
}

/**
 * A pitched roof with a ridge along X: `span` is outside to outside of the walls it sits on, `height` their top.
 * A tie beam beside each pair of rafters keeps them from pushing the walls apart; with `endTies` off
 * the end pairs go without, for a building whose end walls do that job.
 */
function gableRoof(o: RoofSpec & { span: number; height: number; endTies: boolean }): Part[] {
  const ridge = o.rafterStock;
  const parts: Part[] = [];
  let top = 0;
  for (const up of [-1, 1] as const) {
    // Each side rests on the outer top corner of its wall and rises to the ridge board.
    const side = slope({ ...o, rake: o.overhang, through: { y: o.height, z: -up * (o.span / 2) }, up, eave: -up * (o.span / 2 + o.overhang), head: (-up * ridge.thickness) / 2 });
    parts.push(...side.parts);
    top = side.headHeight;
  }
  parts.push(...run(ridge, t("Ridge board"), [-o.length / 2, top, 0], [o.length / 2, top, 0], Y));
  const rafters = rafterPositions(o);
  rafters.forEach((x, i) => {
    if (!o.endTies && (i === 0 || i === rafters.length - 1)) return;
    // On the side of the rafter that faces the middle of the roof, resting on the walls.
    const beside = x + (x > 0 ? -1 : 1) * ridge.thickness;
    parts.push(member(ridge, t("Tie beam"), [beside, o.height + ridge.width / 2, 0], Z, Y, o.span));
  });
  return parts;
}

/** A single slope rising towards +Z: it rests on `low` and `high`, and runs past each by its overhang. */
function leanToRoof(o: Omit<RoofSpec, "pitch"> & { low: Bearing; high: Bearing; overhangHigh?: number }): Part[] {
  const pitch = Math.atan2(o.high.y - o.low.y, o.high.z - o.low.z) / RAD;
  return slope({ ...o, rake: o.overhang, pitch, through: o.low, up: 1, eave: o.low.z - o.overhang, head: o.high.z + (o.overhangHigh ?? o.overhang) }).parts;
}

export type RoofKind = "gable" | "lean";

export interface RoofOptions extends RoofSpec {
  kind: RoofKind;
  /** Outside to outside of the walls it is for. */
  span: number;
  /** Top of those walls. */
  height: number;
}

/** A roof on its own, to set on walls of your own. */
export function buildRoof(o: RoofOptions): Built {
  const tan = Math.tan(o.pitch * RAD);
  // Never below the floor: the eaves hang lower than the top of the walls.
  const height = Math.max(o.height, o.overhang * tan);
  const parts =
    o.kind === "gable"
      ? gableRoof({ ...o, height, endTies: true })
      : leanToRoof({ ...o, low: { y: height, z: -o.span / 2 }, high: { y: height + o.span * tan, z: o.span / 2 } });
  return inLayers([[t("Roof"), parts]]);
}

export interface ShelterOptions extends RoofSpec {
  depth: number;
  /** Top of the beam at the back, the low side. */
  height: number;
  postStock: Stock;
  beamStock: Stock;
  /** Rails between the posts at the back and the sides, to clad; leave out for an open shelter. */
  railStock: Stock | null;
}

/** An open-fronted shelter, as for bikes: posts, a beam front and back, and a roof sloping to the back. */
export function buildShelter(o: ShelterOptions): Built {
  const post = o.postStock;
  const beam = o.beamStock;
  const frame: Part[] = [];
  const rails: Part[] = [];
  const rowZ = o.depth / 2 - post.width / 2;
  const rise = 2 * rowZ * Math.tan(o.pitch * RAD);
  const rows = [
    { z: -rowZ, top: o.height },
    { z: rowZ, top: o.height + rise },
  ];
  const reach = o.length / 2 - post.thickness / 2;
  const columns = spread(reach, POST_SPAN);

  for (const row of rows) {
    for (const x of columns) frame.push(member(post, t("Post"), [x, (row.top - beam.width) / 2, row.z], Y, Z, row.top - beam.width));
    const y = row.top - beam.width / 2;
    // Lengths of beam meet over a post.
    frame.push(...run(beam, t("Beam"), [-o.length / 2, y, row.z], [o.length / 2, y, row.z], Y, columns.map((x) => x + o.length / 2)));
  }

  if (o.railStock) {
    const rail = o.railStock;
    // Two rails in each bay, flush with the outside of the posts, up to the shorter post.
    const heights = [400, o.height - beam.width - 300].filter((y, i, all) => y > rail.width && (i === 0 || y - all[0] > 300));
    for (const y of heights) {
      const z = -(o.depth / 2 - rail.thickness / 2);
      for (let i = 1; i < columns.length; i++) {
        rails.push(...run(rail, t("Rail"), [columns[i - 1] + post.thickness / 2, y, z], [columns[i] - post.thickness / 2, y, z], Y));
      }
      for (const side of [-1, 1]) {
        const x = side * (o.length / 2 - rail.thickness / 2);
        rails.push(...run(rail, t("Rail"), [x, y, -rowZ + post.width / 2], [x, y, rowZ - post.width / 2], Y));
      }
    }
  }

  // The rafters rest on the inner top corner of the high beam and the outer one of the low beam.
  const lean = beam.thickness / 2;
  const roof = leanToRoof({ ...o, low: { y: rows[0].top, z: rows[0].z - lean }, high: { y: rows[1].top, z: rows[1].z - lean }, overhangHigh: o.overhang + beam.thickness });
  return inLayers([
    [t("Frame"), frame],
    [t("Rails"), rails],
    [t("Roof"), roof],
  ]);
}

interface BenchSpec {
  frameStock: Stock;
  slatStock: Stock;
  /** Middle of its footprint, on the floor. */
  at: Vec3;
  length: number;
  depth: number;
  /** Floor to the top of the slats. */
  height: number;
}

/** A sauna bench on its own legs: a frame of rails with slats along it. */
function bench(o: BenchSpec): Part[] {
  const frame = o.frameStock;
  const slat = o.slatStock;
  const thick = frame.thickness;
  const top = o.height - slat.thickness;
  const at = (x: number, y: number, z: number): Vec3 => [o.at[0] + x, o.at[1] + y, o.at[2] + z];
  const parts: Part[] = [];
  const legZ = o.depth / 2 - frame.width / 2;
  const railZ = o.depth / 2 - thick / 2;
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) parts.push(member(frame, t("Bench leg"), at(end * (o.length / 2 - thick / 2), top / 2, side * legZ), Y, Z, top));
    // A long bench gets a leg in the middle, under the rail.
    if (o.length > 1800) parts.push(member(frame, t("Bench leg"), at(0, (top - frame.width) / 2, side * legZ), Y, Z, top - frame.width));
    parts.push(...run(frame, t("Bench rail"), at(-(o.length / 2 - thick), top - frame.width / 2, side * railZ), at(o.length / 2 - thick, top - frame.width / 2, side * railZ), Y));
  }
  // Cross rails carry the slats: one inside each pair of legs and more between.
  for (const x of spread(o.length / 2 - thick * 1.5, 600)) {
    parts.push(...run(frame, t("Bench rail"), at(x, top - frame.width / 2, -(o.depth / 2 - thick)), at(x, top - frame.width / 2, o.depth / 2 - thick), Y));
  }
  const count = Math.max(2, Math.floor((o.depth + 10) / (slat.width + 10)));
  for (let i = 0; i < count; i++) {
    const z = -o.depth / 2 + slat.width / 2 + (i * (o.depth - slat.width)) / (count - 1);
    parts.push(...run(slat, t("Bench slat"), at(-o.length / 2, top + slat.thickness / 2, z), at(o.length / 2, top + slat.thickness / 2, z), Z));
  }
  return parts;
}

export interface CabinOptions extends RoofSpec {
  kind: RoofKind;
  depth: number;
  /** Floor to the top of the walls; with a single slope, of the low wall at the back. */
  wallHeight: number;
  /** Centre to centre between studs and floor joists. */
  studSpacing: number;
  studStock: Stock;
  /** A door in the front wall, or in the end wall at +X; leave out for none. */
  door: { wall: "front" | "end"; width: number; height: number } | null;
  /** A floor frame under the walls; leave out to build on a slab. */
  floor: { joistStock: Stock; panelStock: Stock | null } | null;
  /** Two benches along the back wall, as in a sauna. */
  benches: { frameStock: Stock; slatStock: Stock } | null;
}

/** A framed building: four stud walls, a floor frame if wanted, and a roof. Sheds, garages and saunas are this with different numbers. */
export function buildCabin(o: CabinOptions): Built {
  const stud = o.studStock;
  const deep = stud.width;
  const base = o.floor ? floor({ stock: o.floor.joistStock, panelStock: o.floor.panelStock, length: o.length, depth: o.depth, spacing: o.studSpacing }) : { parts: [], top: 0 };

  const tan = Math.tan(o.pitch * RAD);
  const low = o.wallHeight;
  // With a single slope the front wall is taller: the rafters rest on its inner corner and the back wall's outer one.
  const front = o.kind === "lean" ? low + (o.depth - deep) * tan : low;
  const opening = (which: "front" | "end") => (o.door?.wall === which ? { centre: 0, width: o.door.width, height: o.door.height } : null);
  const common = { stock: stud, headerStock: o.rafterStock, spacing: o.studSpacing };
  const eaveZ = o.depth / 2 - deep / 2;
  const endX = o.length / 2 - deep / 2;
  // The rafters bear on the long walls, and the gable studs on the end walls: a stud goes under each.
  const rafters = rafterPositions(o);
  const within = o.depth / 2 - deep - stud.thickness / 2;
  const rake: number[] = [];
  for (let z = o.studSpacing / 2; z <= within; z += o.studSpacing) rake.push(-z, z);
  const gable = o.kind === "gable";
  // An end wall, with the triangle between it and the roof filled with studs set out from the middle.
  const endWall = (side: 1 | -1) => [
    ...wall({ ...common, base: [side * endX, base.top, 0], along: Z, out: [side, 0, 0], length: o.depth - 2 * deep, height: low, opening: side === 1 ? opening("end") : null, loads: rake }),
    ...rakeStuds({
      stock: stud,
      x: side * endX,
      out: [side, 0, 0],
      from: base.top + low,
      at: rake,
      pitch: o.pitch,
      underside: (z) => base.top + low + (gable ? o.depth / 2 - Math.abs(z) : z + o.depth / 2) * tan,
      rising: (z) => (gable && z > 0 ? -1 : 1),
    }),
  ];
  const roof = gable
    ? gableRoof({ ...o, span: o.depth, height: base.top + low, endTies: false })
    : leanToRoof({ ...o, low: { y: base.top + low, z: -o.depth / 2 }, high: { y: base.top + front, z: o.depth / 2 - deep }, overhangHigh: o.overhang + deep });

  const benches: Part[] = [];
  if (o.benches) {
    const inside = o.depth - 2 * deep;
    const length = o.length - 2 * deep - 20;
    const back = -o.depth / 2 + deep + 5;
    const upper = Math.min(600, inside - 10);
    benches.push(...bench({ ...o.benches, at: [0, base.top, back + upper / 2], length, depth: upper, height: Math.min(1000, low - 900) }));
    // The lower bench goes in front of it where that still leaves room to stand.
    if (inside >= upper + 400 + 500) benches.push(...bench({ ...o.benches, at: [0, base.top, back + upper + 10 + 200], length, depth: 400, height: Math.min(500, (low - 900) / 2) }));
  }
  // A layer for each wall, so one can be hidden to see inside.
  return inLayers([
    [t("Floor"), base.parts],
    [t("Front wall"), wall({ ...common, base: [0, base.top, eaveZ], along: X, out: Z, length: o.length, height: front, opening: opening("front"), loads: rafters })],
    [t("Back wall"), wall({ ...common, base: [0, base.top, -eaveZ], along: X, out: neg(Z), length: o.length, height: low, loads: rafters })],
    [t("Left end wall"), endWall(-1)],
    [t("Right end wall"), endWall(1)],
    [t("Roof"), roof],
    [t("Benches"), benches],
  ]);
}
