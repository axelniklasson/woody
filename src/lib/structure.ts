import type { Stock } from "../types";
import { t } from "../i18n";
import { POST_SPAN, spread, type CabinOptions, type RoofOptions, type ShelterOptions } from "./buildings";

/**
 * A first check that the timber in a generated building is strong enough: bending,
 * shear and sag of what spans, buckling and crushing of what stands, to Eurocode 5
 * (EN 1995-1-1) with loads combined as in EN 1990. Sawn softwood of strength class
 * C24, under a roof but unheated (service class 2).
 *
 * Not looked at: wind, bracing against racking, fixings other than the roof ties,
 * foundations, and anything the user changes after the template is added.
 *
 * Units: N, mm and MPa throughout. Loads are given in kN/m² and turned into N/mm² where they enter.
 */

export type Roofing = "light" | "tiles";

export interface Loading {
  /** Characteristic snow load on the ground, kN/m²: the snow zone of the site. */
  snow: number;
  roofing: Roofing;
}

/** The snow zones of Sweden, kN/m². */
export const SNOW_LOADS = [1, 1.5, 2, 2.5, 3, 3.5, 4.5, 5.5];
export const DEFAULT_LOADING: Loading = { snow: 2, roofing: "light" };

/** What the roof covering weighs with its battens or boards, kN per m² of roof. */
const ROOFING_WEIGHT: Record<Roofing, number> = { light: 0.3, tiles: 0.7 };
/** Floor: its own boards and coverings, and people and things on it (EN 1991-1-1, category A), kN/m². */
const FLOOR = { dead: 0.3, live: 2 };

/** C24 to EN 338: characteristic strengths and stiffness in MPa, density in kg/m³. */
const C24 = { bending: 24, shear: 4, tension: 14.5, compression: 21, crushing: 2.5, stiffness: 11000, stiffness05: 7400, density: 420 };
const MATERIAL_FACTOR = 1.3;
/** Strength left under a load that lasts: a permanent one, and one of medium duration such as snow. */
const DURATION = { permanent: 0.6, medium: 0.8 };
/** Creep: how much a lasting load's sag grows over the years. */
const CREEP = 0.8;
/** Share of the width that counts in shear, for the cracks sawn timber has. */
const CRACKS = 0.67;
const DEAD_FACTOR = 1.35;
const LIVE_FACTOR = 1.5;
/** Largest sag over the years as a fraction of the span. */
const ROOF_SAG = 250;
const FLOOR_SAG = 300;
/** What one 5 × 90 wood screw holds across its length between two 45 mm timbers, N (characteristic). */
const SCREW_HOLD = 1300;
/** More screws than this will not fit where a tie beam laps its rafter. */
const SCREWS_THAT_FIT = 24;
/** Depths sawn timber is sold in. */
const DEPTHS = [45, 70, 95, 120, 145, 170, 195, 220];
const RAD = Math.PI / 180;
/** kN/m² in N/mm². */
const AREA = 1e-3;

export type Mode = "bending" | "shear" | "sag" | "buckling" | "crushing" | "tension" | "fixing";

export interface Check {
  /** What is checked, in the user's language. */
  name: string;
  /** Its cross-section, as on the timber rack. */
  size: string;
  /** The span or height the check is for, mm. */
  span: number;
  /** What it is closest to failing in. */
  mode: Mode;
  /** Load over capacity for that: above 1 is too weak. */
  use: number;
  /** More to know, such as the force a joint must take. */
  note?: string;
  /** What would make it pass; set when it does not. */
  advice?: string;
}

interface Section {
  /** Across the load. */
  b: number;
  /** Along it. */
  h: number;
}

/** A load in its two parts, each in N or N/mm: what is always there, and what comes and goes. */
interface Load {
  dead: number;
  live: number;
}

const onEdge = (stock: Stock): Section => ({ b: stock.thickness, h: stock.width });
const sizeOf = (s: Section) => `${Math.min(s.b, s.h)} × ${Math.max(s.b, s.h)}`;
const strength = (characteristic: number, duration: number) => (duration * characteristic) / MATERIAL_FACTOR;
/** Weight of a length of timber, N per mm. */
const weight = (s: Section) => s.b * s.h * C24.density * 9.81e-9;
const scale = (load: Load, by: number): Load => ({ dead: load.dead * by, live: load.live * by });

/** The design cases: the dead load alone, which lasts for ever, and with the live load on top. */
function cases(load: Load): [number, number][] {
  return [
    [DEAD_FACTOR * load.dead, DURATION.permanent],
    [DEAD_FACTOR * load.dead + LIVE_FACTOR * load.live, DURATION.medium],
  ];
}

/** The largest of load over strength across the design cases. */
function worst(load: Load, stress: (design: number) => number, characteristic: number): number {
  return Math.max(...cases(load).map(([design, duration]) => stress(design) / strength(characteristic, duration)));
}

type Result = Pick<Check, "mode" | "use">;
const governing = (...results: Result[]): Result => results.reduce((a, b) => (b.use > a.use ? b : a));

/**
 * A beam on two supports under an even load in N/mm along the level `span`. `pitch`
 * tilts it, as a rafter; `lingering` is the share of the live load that stays long
 * enough to make the timber creep.
 */
function beam(s: Section, span: number, load: Load, sagLimit: number, lingering: number, pitch = 0): Result {
  const cos = Math.cos(pitch * RAD);
  const full = { dead: load.dead + weight(s) / cos, live: load.live };
  const modulus = (s.b * s.h ** 2) / 6;
  const inertia = (s.b * s.h ** 3) / 12;
  const creeping = full.dead * (1 + CREEP) + full.live * (1 + lingering * CREEP);
  return governing(
    { mode: "bending", use: worst(full, (w) => (w * span ** 2) / 8 / modulus, C24.bending) },
    { mode: "shear", use: worst(full, (w) => (1.5 * ((w * span) / 2) * cos) / (CRACKS * s.b * s.h), C24.shear) },
    { mode: "sag", use: (5 * creeping * span ** 4) / (384 * C24.stiffness * inertia) / cos / (span / sagLimit) },
  );
}

/** A post or stud pressed end to end by `load` in N, free to bow in the direction of `depth` over `length`. */
function column(s: Section, depth: number, length: number, load: Load): Result {
  const slenderness = (length / (depth / Math.sqrt(12)) / Math.PI) * Math.sqrt(C24.compression / C24.stiffness05);
  const k = 0.5 * (1 + 0.2 * (slenderness - 0.3) + slenderness ** 2);
  const reduction = Math.min(1, 1 / (k + Math.sqrt(k ** 2 - slenderness ** 2)));
  return { mode: "buckling", use: worst(load, (n) => n / (s.b * s.h) / reduction, C24.compression) };
}

/**
 * Timber squeezed across its grain by `load` in N over a patch `width` wide and `along`
 * long. The patch counts as 30 mm longer each way the timber carries on past it, and as
 * stronger where the timber rests on separate supports than where it lies on something.
 */
function crush(width: number, along: number, carriesOn: 1 | 2, onSupports: boolean, load: Load): Result {
  const area = width * (along + 30 * carriesOn);
  return { mode: "crushing", use: worst(load, (n) => n / area / (onSupports ? 1.5 : 1.25), C24.crushing) };
}

/** What to tell the user about a member that fails, given the next size that would pass, if there is one. */
type Advice = (size: string | null) => string;

const closer: Advice = (size) =>
  size ? t("Needs {size}, or set them closer together.", { size }) : t("Too much for sawn timber: set them closer together or shorten the span.");

/** Wraps up a spanning member's check; when it fails, looks for the next depth of the same thickness that passes. */
function spanning(name: string, s: Section, span: number, check: (section: Section) => Result, advice: Advice = closer): Check {
  const result = check(s);
  if (result.use <= 1) return { name, size: sizeOf(s), span, ...result };
  const depth = DEPTHS.find((h) => h > s.h && check({ b: s.b, h }).use <= 1);
  return { name, size: sizeOf(s), span, ...result, advice: advice(depth ? sizeOf({ b: s.b, h: depth }) : null) };
}

/** The roof's load on the ground it covers, N/mm²: its own weight, and snow by EN 1991-1-3. */
function roofLoad(pitch: number, loading: Loading): Load {
  const shape = pitch <= 30 ? 0.8 : Math.max(0, (0.8 * (60 - pitch)) / 30);
  return { dead: (ROOFING_WEIGHT[loading.roofing] * AREA) / Math.cos(pitch * RAD), live: shape * loading.snow * AREA };
}

/** Snow lingers a little; how much of it counts towards creep (the Swedish annex to EN 1990). */
const snowLingers = (loading: Loading) => (loading.snow >= 3 ? 0.2 : loading.snow >= 2 ? 0.1 : 0);

interface RoofFrame {
  kind: RoofOptions["kind"];
  rafterStock: Stock;
  spacing: number;
  pitch: number;
  /** Level distance a rafter spans between what it rests on. */
  span: number;
  /** Outside to outside of the walls, for the pull in a pitched roof's tie beams. */
  width: number;
}

/** The rafters, and for a pitched roof the tie beams that stop them spreading. */
function roofChecks(o: RoofFrame, loading: Loading): Check[] {
  const area = roofLoad(o.pitch, loading);
  const line = scale(area, o.spacing);
  const section = onEdge(o.rafterStock);
  const checks = [spanning(t("Rafters"), section, o.span, (s) => beam(s, o.span, line, ROOF_SAG, snowLingers(loading), o.pitch))];
  if (o.kind === "gable") {
    // A pair of rafters leaning on each other push outwards at the foot with their load times a quarter of the width over the rise.
    const lever = o.width / (4 * Math.tan(o.pitch * RAD));
    const pull = { dead: (line.dead + weight(section) / Math.cos(o.pitch * RAD)) * lever, live: line.live * lever };
    const screws = Math.ceil(worst(pull, (n) => n, SCREW_HOLD));
    const force = Math.max(...cases(pull).map(([n]) => n));
    const result = governing({ mode: "tension", use: worst(pull, (n) => n / (section.b * section.h), C24.tension) }, { mode: "fixing", use: screws / SCREWS_THAT_FIT });
    checks.push({
      name: t("Tie beams"),
      size: sizeOf(section),
      span: o.width,
      ...result,
      note: t("Each end pulls {force} kN on its rafter: {count} screws 5 × 90, or a nail plate.", { force: Math.round(force / 100) / 10, count: screws }),
      advice: result.use > 1 ? t("The roof pushes out too hard for a screwed tie: make it steeper, or choose a single slope.") : undefined,
    });
  }
  return checks;
}

export function checkRoof(o: RoofOptions, loading: Loading): Check[] {
  const span = o.kind === "gable" ? o.span / 2 - o.rafterStock.thickness / 2 : o.span;
  return roofChecks({ ...o, span, width: o.span }, loading);
}

export function checkShelter(o: ShelterOptions, loading: Loading): Check[] {
  const post = o.postStock;
  const beamSection = onEdge(o.beamStock);
  const span = o.depth - post.width;
  const checks = roofChecks({ kind: "lean", rafterStock: o.rafterStock, spacing: o.spacing, pitch: o.pitch, span, width: span }, loading);

  // The high beam carries half the rafters' span and the longer overhang.
  const strip = span / 2 + o.overhang + o.beamStock.thickness;
  const rafterWeight = (weight(onEdge(o.rafterStock)) / Math.cos(o.pitch * RAD) / o.spacing) * strip;
  const area = roofLoad(o.pitch, loading);
  const line = { dead: area.dead * strip + rafterWeight, live: area.live * strip };
  const columns = spread(o.length / 2 - post.thickness / 2, POST_SPAN);
  const bay = columns[1] - columns[0];
  // A beam running over a middle post leans on it harder than on the end ones.
  const share = columns.length > 2 ? 1.25 : 0.5;
  const onPost = (s: Section): Load => scale({ dead: line.dead + weight(s), live: line.live }, share * bay);
  checks.push(
    spanning(
      t("Beams"),
      beamSection,
      bay,
      (s) => governing(beam(s, bay, line, ROOF_SAG, snowLingers(loading)), crush(s.b, post.thickness, columns.length > 2 ? 2 : 1, true, onPost(s))),
      (size) => (size ? t("Needs {size}.", { size }) : t("Too much for a beam this thin: use glulam, or two beams side by side.")),
    ),
  );

  const height = o.height + span * Math.tan(o.pitch * RAD) - o.beamStock.width;
  const postSection = { b: post.thickness, h: post.width };
  const load = onPost(beamSection);
  const result = column(postSection, Math.min(post.thickness, post.width), height, { dead: load.dead + weight(postSection) * height, live: load.live });
  checks.push({ name: t("Posts"), size: sizeOf(postSection), span: height, ...result, advice: result.use > 1 ? t("Use thicker posts, or make the shelter lower.") : undefined });
  return checks;
}

export function checkCabin(o: CabinOptions, loading: Loading): Check[] {
  const stud = o.studStock;
  const thick = stud.thickness;
  const gable = o.kind === "gable";
  const span = gable ? o.depth / 2 - o.rafterStock.thickness / 2 : o.depth - stud.width;
  const checks = roofChecks({ kind: o.kind, rafterStock: o.rafterStock, spacing: o.spacing, pitch: o.pitch, span, width: o.depth }, loading);

  // What one rafter puts on the wall under it: its share of the roof out to the eave.
  const area = roofLoad(o.pitch, loading);
  const strip = (gable ? o.depth / 2 : span / 2 + stud.width) + o.overhang;
  const rafterWeight = (weight(onEdge(o.rafterStock)) / Math.cos(o.pitch * RAD)) * strip;
  const onWall: Load = { dead: area.dead * o.spacing * strip + rafterWeight, live: area.live * o.spacing * strip };

  // A stud bows across the wall; along it the cladding holds it straight. It also presses into the bottom plate.
  const height = o.wallHeight + (gable ? 0 : span * Math.tan(o.pitch * RAD)) - 2 * thick;
  const studSection = { b: thick, h: stud.width };
  const studLoad = { dead: onWall.dead + weight(studSection) * height, live: onWall.live };
  const studs = governing(column(studSection, stud.width, height, studLoad), crush(stud.width, thick, 2, false, studLoad));
  checks.push({ name: t("Studs"), size: sizeOf(studSection), span: height, ...studs, advice: studs.use > 1 ? t("Use deeper studs, or set the rafters closer together.") : undefined });

  if (o.door) {
    // Over a door in a long wall the header takes the rafters; in an end wall, the strip of roof over that wall.
    const eave = o.door.wall === "front";
    const line = eave ? scale(onWall, 1 / o.spacing) : scale(area, o.spacing / 2 + o.overhang);
    const across = o.door.width + thick;
    const header = onEdge(o.rafterStock);
    checks.push(
      spanning(
        t("Header over the door"),
        header,
        across,
        (s) => {
          const end = scale({ dead: line.dead + weight(s), live: line.live }, across / 2);
          return governing(beam(s, across, line, ROOF_SAG, snowLingers(loading)), crush(s.b, thick, 1, true, end));
        },
        (size) => (size ? t("Needs {size}: it is cut from the rafter timber. Or make the door narrower.", { size }) : t("Too wide a door for a sawn timber header: make it narrower.")),
      ),
    );
  }

  if (o.floor) {
    const joist = onEdge(o.floor.joistStock);
    const across = o.depth - 2 * joist.b;
    const line = scale(FLOOR, o.studSpacing * AREA);
    checks.push(spanning(t("Floor joists"), joist, across, (s) => beam(s, across, line, FLOOR_SAG, 0.3)));
  }
  return checks;
}
