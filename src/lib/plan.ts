import type { FastenerId, JointChoice, Part, Project } from "../types";
import { t, tk } from "../i18n";
import { partBounds } from "./geometry";
import { findJoints, type Joint } from "./joints";

/** Something to buy for the joints: a size of screw, a bracket, glue. */
export interface HardwareNeed {
  /** Stable id, e.g. `screw:5x90`; shopping products are pinned under `hw:<key>`. */
  key: string;
  name: string;
  /** What to type into a store's search box, in the language the stores use. */
  search: string;
  qty: number;
  /** Bought once however many joints use it, like a bottle of glue. */
  once?: boolean;
}

export const FASTENER_LABEL: Record<FastenerId, string> = {
  screws: tk("Screws, straight through"),
  nails: tk("Nails, straight through"),
  angled: tk("Screws at an angle"),
  bracket: tk("Angle bracket"),
  hanger: tk("Joist hanger (balksko)"),
  dowels: tk("Dowels and glue"),
  glue: tk("Glue only"),
  none: tk("No fastener"),
};

/** What the quantity field counts for each fastener; null when there is nothing to count. */
export const FASTENER_UNIT: Record<FastenerId, string | null> = {
  screws: tk("screws"),
  nails: tk("nails"),
  angled: tk("screws"),
  bracket: tk("brackets"),
  hanger: tk("hangers"),
  dowels: tk("dowels"),
  glue: null,
  none: null,
};

const SCREW_LENGTHS = [12, 16, 20, 25, 30, 35, 40, 45, 50, 60, 70, 80, 90, 100, 120, 140, 160];
/** A straight screw longer than this is not a thing you find on the shelf. */
const LONGEST_SCREW = SCREW_LENGTHS[SCREW_LENGTHS.length - 1];

const size = (a: number, b: number) => `${a} × ${b}`;
const swedish = (n: number) => String(n).replace(".", ",");

/** `grip` is the narrowest wood the screw bites into; a fat screw splits a thin edge. */
function screwGauge(length: number, grip = Infinity): number {
  const byLength = length <= 20 ? 3.5 : length <= 45 ? 4 : length <= 60 ? 4.5 : length <= 100 ? 5 : 6;
  return Math.min(byLength, grip < 16 ? 3.5 : grip < 30 ? 4 : 6);
}

function screw(length: number, grip = Infinity): Omit<HardwareNeed, "qty"> {
  const d = screwGauge(length, grip);
  return { key: `screw:${d}x${length}`, name: t("Wood screw {size}", { size: size(d, length) }), search: `träskruv ${swedish(d)}x${length}` };
}

/** The shortest standard length that reaches `want`, without going past `max`. */
function screwLength(want: number, max: number): number {
  const fits = SCREW_LENGTHS.filter((l) => l <= max);
  return fits.find((l) => l >= want) ?? fits[fits.length - 1] ?? SCREW_LENGTHS[0];
}

/** Length of a screw driven square through the joint: through the first part and well into the second. */
function straightLength(joint: Joint): number {
  const through = joint.throughDepth;
  return screwLength(through + Math.min(50, Math.max(25, through)), through + joint.intoDepth - 5);
}

/** Wire nails as the shops stock them: length and gauge. */
const NAILS: [length: number, gauge: number][] = [
  [25, 1.4],
  [35, 1.7],
  [50, 2],
  [60, 2.3],
  [75, 2.8],
  [100, 3.4],
  [125, 4],
  [150, 5.1],
];
/** A nail is about this many times as long as the wood it goes through is thick. */
const NAIL_REACH = 2.5;
/** Wood thicker than this is past what the longest nail holds. */
const THICKEST_NAILED = NAILS[NAILS.length - 1][0] / NAIL_REACH;

/** A nail driven square through the joint, stopping short of the far side. */
function nailSize(joint: Joint): [length: number, gauge: number] {
  const fits = NAILS.filter(([length]) => length <= joint.throughDepth + joint.intoDepth - 5);
  return fits.find(([l]) => l >= joint.throughDepth * NAIL_REACH) ?? fits[fits.length - 1] ?? NAILS[0];
}

function nail(joint: Joint): Omit<HardwareNeed, "qty"> {
  const [length, gauge] = nailSize(joint);
  return { key: `nail:${gauge}x${length}`, name: t("Wire nail {size}", { size: size(length, gauge) }), search: `trådspik ${length}x${swedish(gauge)}` };
}

/** The short screws that fill the holes of a bracket or hanger; they must not come out the far side. */
function anchor(thinnest: number): Omit<HardwareNeed, "qty"> {
  if (thinnest >= 40) return { key: "anchor:5x40", name: t("Anchor screw {size}", { size: size(5, 40) }), search: "ankarskruv 5x40" };
  return screw(screwLength(thinnest - 2, thinnest - 2));
}

/** A function, not a constant, so the name follows the language in use when the plan is built. */
const glue = (): HardwareNeed => ({ key: "glue", name: t("Wood glue"), search: "trälim", qty: 1, once: true });

const thin = (part: Part) => Math.min(part.thickness, part.width);
const wide = (part: Part) => Math.max(part.thickness, part.width);

/** Screws and nails go in at chosen spots of the joint; the other fasteners are only counted. */
export type Placeable = "screws" | "nails";

export const isPlaceable = (fastener: FastenerId): fastener is Placeable => fastener === "screws" || fastener === "nails";

/**
 * How wide the head of the screw or nail this joint takes is, in mm. A countersunk
 * screw head is about twice its thread, a wire nail's a little more than twice its gauge.
 */
export function headDiameter(joint: Joint, fastener: Placeable): number {
  return fastener === "screws" ? screwGauge(straightLength(joint), joint.short) * 2 : nailSize(joint)[1] * 2.3;
}

/** The slots of a joint that hold a screw, and the ones that hold a nail. */
export interface Placed {
  screws: number[];
  nails: number[];
}

/** What the user put where on a joint, less what the joint has no room for or cannot take. */
export function placedSpots(joint: Joint, saved: JointChoice | undefined): Placed {
  if (!saved || !isPlaceable(saved.fastener)) return { screws: [], nails: [] };
  const options = fastenerOptions(joint);
  const kept = (kind: Placeable) => (options.includes(kind) ? (saved[kind] ?? []).filter((slot) => joint.spots[slot]) : []);
  const screws = kept("screws");
  return { screws, nails: kept("nails").filter((slot) => !screws.includes(slot)) };
}

export function fastenerOptions(joint: Joint): FastenerId[] {
  const straight: FastenerId[] = [
    ...(joint.throughDepth + 25 <= LONGEST_SCREW ? (["screws"] as const) : []),
    ...(joint.throughDepth <= THICKEST_NAILED ? (["nails"] as const) : []),
  ];
  if (joint.kind === "butt") return [...straight, "angled", "bracket", "hanger", "dowels", "glue", "none"];
  if (joint.kind === "face") return [...straight, "angled", "dowels", "glue", "none"];
  return ["glue", "dowels", "angled", "bracket", "none"];
}

/** Screws straight through when the wood is thin enough to reach across, glue for mitres. */
export function suggestedFastener(joint: Joint): FastenerId {
  if (joint.kind === "end") return "glue";
  return joint.throughDepth <= 60 ? "screws" : "angled";
}

export function suggestedQty(joint: Joint, fastener: FastenerId): number {
  const long = joint.long;
  switch (fastener) {
    case "screws":
    case "nails":
      if (joint.kind === "butt") return Math.min(5, 2 + Math.floor(long / 120));
      return long < 120 ? 2 : Math.max(2, Math.round(long / 250) + 1);
    case "angled":
      return long < 120 ? 2 : 4;
    case "bracket":
      return long < 130 ? 1 : 2;
    case "hanger":
      return 1;
    case "dowels":
      return Math.max(2, Math.round(long / 200) + 1);
    default:
      return 0;
  }
}

interface Fixing {
  hardware: HardwareNeed[];
  text: string;
}

/** What one joint needs and how to make it. `a` is the end part of a butt joint. */
function fixing(
  joint: Joint,
  fastener: FastenerId,
  qty: number,
  a: Part,
  b: Part,
  nameOf: (part: Part) => string,
  isPanel: (part: Part) => boolean,
): Fixing {
  const A = nameOf(a);
  const B = nameOf(b);
  const thinnest = Math.min(thin(a), thin(b));

  // Each case is a whole sentence per variant, so a language can order the words its own way.
  switch (fastener) {
    case "screws": {
      const item = screw(straightLength(joint), joint.short);
      const through = joint.through === a.id ? A : B;
      const into = joint.through === a.id ? B : A;
      const words = { qty, screw: item.name.toLowerCase(), through, into };
      const text =
        joint.kind !== "butt"
          ? t("Drive {qty} × {screw} through {through} into {into}. Pre-drill {through} so it does not split.", words)
          : isPanel(a)
            ? t("Drive {qty} × {screw} through {through} into the edge of {into}. Pre-drill {through} so it does not split.", words)
            : t("Drive {qty} × {screw} through {through} into the end of {into}. Pre-drill {through} so it does not split.", words);
      return { hardware: [{ ...item, qty }], text };
    }
    case "nails": {
      const item = nail(joint);
      const through = joint.through === a.id ? A : B;
      const into = joint.through === a.id ? B : A;
      const words = { qty, nail: item.name.toLowerCase(), through, into };
      const text =
        joint.kind !== "butt"
          ? t("Drive {qty} × {nail} through {through} into {into}.", words)
          : isPanel(a)
            ? t("Drive {qty} × {nail} through {through} into the edge of {into}.", words)
            : t("Drive {qty} × {nail} through {through} into the end of {into}.", words);
      return { hardware: [{ ...item, qty }], text };
    }
    case "angled": {
      const item = screw(thinnest < 30 ? 40 : thinnest < 60 ? 70 : 90, joint.short);
      const words = { qty, screw: item.name.toLowerCase(), a: A, b: B };
      const text =
        joint.kind !== "butt"
          ? t("Drive {qty} × {screw} at an angle across the joint between {a} and {b}. Pre-drill, or use pocket holes.", words)
          : isPanel(a)
            ? t("Drive {qty} × {screw} at an angle through the edge of {a} into {b}, half from each side. Pre-drill, or use pocket holes.", words)
            : t("Drive {qty} × {screw} at an angle through the end of {a} into {b}, half from each side. Pre-drill, or use pocket holes.", words);
      return { hardware: [{ ...item, qty }], text };
    }
    case "bracket": {
      const leg = joint.long < 70 ? 50 : joint.long < 130 ? 70 : 90;
      const perBracket = leg === 50 ? 4 : leg === 70 ? 6 : 8;
      const screws = { ...anchor(thinnest), qty: qty * perBracket };
      const words = { a: A, b: B, qty, size: size(leg, leg), n: screws.qty, screws: screws.name.toLowerCase() };
      return {
        hardware: [{ key: `bracket:${leg}`, name: t("Angle bracket {size}", { size: size(leg, leg) }), search: `vinkelbeslag ${leg}x${leg}`, qty }, screws],
        text:
          qty === 1
            ? t("Fix {a} to {b} with 1 angle bracket {size} and {n} × {screws}.", words)
            : t("Fix {a} to {b} with {qty} angle brackets {size} and {n} × {screws}.", words),
      };
    }
    case "hanger": {
      const thick = thin(a);
      const w = wide(a);
      const screws = { ...anchor(thinnest), qty: qty * (w <= 120 ? 12 : w <= 170 ? 16 : 20) };
      const words = { a: A, b: B, qty, size: size(thick, w), n: screws.qty, screws: screws.name.toLowerCase() };
      return {
        hardware: [{ key: `hanger:${thick}x${w}`, name: t("Joist hanger {size}", { size: size(thick, w) }), search: `balksko ${thick}x${w}`, qty }, screws],
        text:
          qty === 1
            ? t("Fix 1 joist hanger {size} to {b}, drop {a} into it and fill the holes with {n} × {screws}.", words)
            : t("Fix {qty} joist hangers {size} to {b}, drop {a} into it and fill the holes with {n} × {screws}.", words),
      };
    }
    case "dowels": {
      const [d, l] = thinnest < 20 ? [6, 30] : thinnest < 40 ? [8, 40] : [10, 40];
      return {
        hardware: [{ key: `dowel:${d}x${l}`, name: t("Wood dowel {size}", { size: size(d, l) }), search: `träplugg ${d}x${l}`, qty }, glue()],
        text: t("Join {a} and {b} with {qty} × wood dowel {size} and glue. Clamp until the glue sets.", { a: A, b: B, qty, size: size(d, l) }),
      };
    }
    case "glue":
      return { hardware: [glue()], text: t("Glue {a} to {b} and clamp until the glue sets.", { a: A, b: B }) };
    case "none":
      return { hardware: [], text: t("{a} rests against {b}; nothing holds it.", { a: A, b: B }) };
  }
}

/** A joint the user put both screws and nails in. */
function mixedFixing(joint: Joint, screws: number, nails: number, a: Part, b: Part, nameOf: (part: Part) => string, isPanel: (part: Part) => boolean): Fixing {
  const screwItem = screw(straightLength(joint), joint.short);
  const nailItem = nail(joint);
  const through = nameOf(joint.through === a.id ? a : b);
  const into = nameOf(joint.through === a.id ? b : a);
  const words = { screws, screw: screwItem.name.toLowerCase(), nails, nail: nailItem.name.toLowerCase(), through, into };
  const text =
    joint.kind !== "butt"
      ? t("Drive {screws} × {screw} and {nails} × {nail} through {through} into {into}. Pre-drill {through} for the screws so it does not split.", words)
      : isPanel(a)
        ? t("Drive {screws} × {screw} and {nails} × {nail} through {through} into the edge of {into}. Pre-drill {through} for the screws so it does not split.", words)
        : t("Drive {screws} × {screw} and {nails} × {nail} through {through} into the end of {into}. Pre-drill {through} for the screws so it does not split.", words);
  return { hardware: [{ ...screwItem, qty: screws }, { ...nailItem, qty: nails }], text };
}

export interface PlanJoint {
  joint: Joint;
  /** The part already in place that this joint fixes the new part to. */
  other: Part;
  fastener: FastenerId;
  options: FastenerId[];
  qty: number;
  suggestedQty: number;
  /** True when the user picked the fastener or the number. */
  custom: boolean;
  /** The slots the user put a screw or a nail in, in the drawing; then `qty` is how many there are in all. */
  placed: Placed;
  /** Both screws and nails were placed on this joint. */
  mixed: boolean;
  hardware: HardwareNeed[];
  text: string;
}

export interface PlanStep {
  /** `part:<id>`; what the step's check-off is stored under. */
  key: string;
  number: number;
  part: Part;
  joints: PlanJoint[];
  /** Ids of the parts already in place when this step starts. */
  placed: string[];
  /** Touches no other part, so nothing in the plan holds it. */
  loose: boolean;
}

export interface Plan {
  steps: PlanStep[];
  /** Everything the joints need, summed over the whole build. */
  hardware: HardwareNeed[];
}

function resolve(
  joint: Joint,
  saved: JointChoice | undefined,
): { fastener: FastenerId; qty: number; suggested: number; custom: boolean; placed: Placed } {
  const placed = placedSpots(joint, saved);
  const count = placed.screws.length + placed.nails.length;
  if (count > 0) {
    const kind = placed.screws.length ? "screws" : "nails";
    return { fastener: kind, qty: count, suggested: suggestedQty(joint, kind), custom: true, placed };
  }
  const options = fastenerOptions(joint);
  const picked = saved && options.includes(saved.fastener) ? saved.fastener : null;
  const fastener = picked ?? suggestedFastener(joint);
  const suggested = suggestedQty(joint, fastener);
  const ownQty = picked && typeof saved?.qty === "number" && saved.qty >= 1 && suggested > 0 ? Math.round(saved.qty) : null;
  return { fastener, qty: ownQty ?? suggested, suggested, custom: picked !== null, placed };
}

const HARDWARE_ORDER = ["screw", "nail", "anchor", "bracket", "hanger", "dowel", "glue"];

function sumHardware(needs: HardwareNeed[]): HardwareNeed[] {
  const byKey = new Map<string, HardwareNeed>();
  for (const need of needs) {
    const have = byKey.get(need.key);
    if (!have) byKey.set(need.key, { ...need });
    else if (!need.once) have.qty += need.qty;
  }
  const rank = (key: string) => HARDWARE_ORDER.indexOf(key.split(":")[0]);
  return [...byKey.values()].sort((x, y) => rank(x.key) - rank(y.key) || x.key.localeCompare(y.key, "en", { numeric: true }));
}

/**
 * An order to build in, from the floor up: start with the lowest part, then
 * keep adding the lowest part that touches something already in place. Each
 * step is one part and the joints that fix it to what is there.
 */
export function buildPlan(project: Project, labels: Map<string, string>): Plan {
  const parts = project.parts;
  const joints = findJoints(parts);
  const byId = new Map(parts.map((p) => [p.id, p]));
  const index = new Map(parts.map((p, i) => [p.id, i]));
  const low = new Map(parts.map((p) => [p.id, Math.round(partBounds(p).min[1])]));
  const touching = new Map<string, Joint[]>(parts.map((p) => [p.id, []]));
  for (const joint of joints) {
    touching.get(joint.a)!.push(joint);
    touching.get(joint.b)!.push(joint);
  }
  const nameOf = (part: Part) => `${labels.get(part.id) ?? "?"} ${part.name}`;
  const sheets = new Set(project.stock.filter((x) => x.kind === "sheet").map((x) => x.id));
  const isPanel = (part: Part) => sheets.has(part.stockId);
  const byHeight = (x: Part, y: Part) => low.get(x.id)! - low.get(y.id)! || index.get(x.id)! - index.get(y.id)!;

  const placed: string[] = [];
  const isPlaced = new Set<string>();
  const waiting = new Set(parts.filter((p) => touching.get(p.id)!.length > 0).map((p) => p.id));
  const steps: PlanStep[] = [];
  const hardware: HardwareNeed[] = [];
  const place = (id: string) => {
    placed.push(id);
    isPlaced.add(id);
    waiting.delete(id);
  };

  while (waiting.size) {
    const linksTo = (id: string) => touching.get(id)!.filter((j) => isPlaced.has(j.a === id ? j.b : j.a));
    const ready = [...waiting].map((id) => byId.get(id)!).filter((p) => linksTo(p.id).length > 0);
    if (ready.length === 0) {
      // Nothing touches what is built so far: this part starts a new assembly on its own.
      const start = [...waiting].map((id) => byId.get(id)!).sort((x, y) => byHeight(x, y) || y.length * y.width * y.thickness - x.length * x.width * x.thickness)[0];
      place(start.id);
      continue;
    }
    const part = ready.sort((x, y) => low.get(x.id)! - low.get(y.id)! || linksTo(y.id).length - linksTo(x.id).length || byHeight(x, y))[0];
    const stepJoints: PlanJoint[] = linksTo(part.id)
      .sort((x, y) => index.get(x.a === part.id ? x.b : x.a)! - index.get(y.a === part.id ? y.b : y.a)!)
      .map((joint) => {
        const other = byId.get(joint.a === part.id ? joint.b : joint.a)!;
        const choice = resolve(joint, project.joints[joint.key]);
        const { screws, nails } = choice.placed;
        const mixed = screws.length > 0 && nails.length > 0;
        const [a, b] = [byId.get(joint.a)!, byId.get(joint.b)!];
        const made = mixed ? mixedFixing(joint, screws.length, nails.length, a, b, nameOf, isPanel) : fixing(joint, choice.fastener, choice.qty, a, b, nameOf, isPanel);
        const placedCount = screws.length + nails.length;
        hardware.push(...made.hardware);
        return {
          joint,
          other,
          fastener: choice.fastener,
          options: fastenerOptions(joint),
          qty: choice.qty,
          suggestedQty: choice.suggested,
          custom: choice.custom,
          placed: choice.placed,
          mixed,
          hardware: made.hardware,
          // Says where they go when the user chose the spots, so the count does not read as a guess.
          text: placedCount === 0 ? made.text : `${made.text} ${placedCount === 1 ? t("Put it where the drawing shows.") : t("Put them where the drawing shows.")}`,
        };
      });
    steps.push({ key: `part:${part.id}`, number: steps.length + 1, part, joints: stepJoints, placed: [...placed], loose: false });
    place(part.id);
  }

  for (const part of parts.filter((p) => !isPlaced.has(p.id)).sort(byHeight)) {
    // A single part is the whole build; anything else left over floats free.
    if (parts.length > 1) steps.push({ key: `part:${part.id}`, number: steps.length + 1, part, joints: [], placed: [...placed], loose: true });
    place(part.id);
  }

  return { steps, hardware: sumHardware(hardware) };
}

/** Key of the "get the hardware together" to-do. */
export const HARDWARE_TODO = "prep:hardware";

export interface PlanProgress {
  done: number;
  total: number;
}

export function planProgress(project: Project, plan: Plan): PlanProgress {
  const keys = [...(plan.hardware.length ? [HARDWARE_TODO] : []), ...plan.steps.map((s) => s.key)];
  return {
    done: keys.filter((k) => project.planDone[k]).length + project.planNotes.filter((n) => n.done).length,
    total: keys.length + project.planNotes.length,
  };
}

/** The plan as a plain-text checklist, for a notes app or a message. */
export function planText(project: Project, plan: Plan, labels: Map<string, string>): string {
  const box = (done: boolean) => (done ? "[x]" : "[ ]");
  const lines = [t("{name}, assembly plan", { name: project.name }), ""];
  if (plan.hardware.length) {
    lines.push(t("Hardware"), ...plan.hardware.map((h) => `- ${h.qty} × ${h.name}`), "");
  }
  lines.push(t("Steps"));
  lines.push(`${box(project.parts.length > 0 && project.parts.every((p) => p.done))} ${t("Cut and label all {n} parts", { n: project.parts.length })}`);
  if (plan.hardware.length) lines.push(`${box(!!project.planDone[HARDWARE_TODO])} ${t("Get the hardware together")}`);
  for (const step of plan.steps) {
    const part = `${labels.get(step.part.id) ?? "?"} ${step.part.name}`;
    lines.push(`${box(!!project.planDone[step.key])} ${step.number}. ${step.loose ? t("Place {part}", { part }) : t("Attach {part}", { part })}`);
    if (step.loose) lines.push(`    ${t("It does not touch any other part.")}`);
    // Four identical legs give four identical lines; say it once.
    const counts = new Map<string, number>();
    for (const joint of step.joints) counts.set(joint.text, (counts.get(joint.text) ?? 0) + 1);
    for (const [text, count] of counts) lines.push(`    ${text}${count > 1 ? ` ${t("Same at each of the {count} joints.", { count })}` : ""}`);
  }
  for (const note of project.planNotes) {
    if (note.text.trim()) lines.push(`${box(note.done)} ${note.text.trim()}`);
  }
  return `${lines.join("\n")}\n`;
}
