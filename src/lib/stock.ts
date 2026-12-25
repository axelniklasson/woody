import type { FastenerId, Finish, JointChoice, Layer, Part, PlanNote, ProductLink, Project, Stock, Supply } from "../types";
import { t, tk } from "../i18n";
import { cleanProductUrl, DEFAULT_STORE, STORES } from "./stores";

export function newId(): string {
  return Math.random().toString(36).slice(2, 10);
}

const LUMBER_LENGTHS = [2400, 3000, 3600, 4200, 4800];

/** Common metric sizes to start from; everything is editable per project. */
export function defaultStock(): Stock[] {
  return [
    { id: "l-45x45", kind: "lumber", name: "45 × 45", thickness: 45, width: 45, lengths: LUMBER_LENGTHS, color: "#d8b07a" },
    { id: "l-45x70", kind: "lumber", name: "45 × 70", thickness: 45, width: 70, lengths: LUMBER_LENGTHS, color: "#d2a56c" },
    { id: "l-45x95", kind: "lumber", name: "45 × 95", thickness: 45, width: 95, lengths: LUMBER_LENGTHS, color: "#cc9c61" },
    { id: "l-45x145", kind: "lumber", name: "45 × 145", thickness: 45, width: 145, lengths: LUMBER_LENGTHS, color: "#c49257" },
    { id: "l-22x95", kind: "lumber", name: "22 × 95", thickness: 22, width: 95, lengths: LUMBER_LENGTHS, color: "#e3c495" },
    { id: "l-22x145", kind: "lumber", name: "22 × 145", thickness: 22, width: 145, lengths: LUMBER_LENGTHS, color: "#dcba88" },
    { id: "s-ply12", kind: "sheet", name: "Plywood 12", thickness: 12, width: 1220, lengths: [2440], color: "#e9d3a6" },
    { id: "s-ply18", kind: "sheet", name: "Plywood 18", thickness: 18, width: 1220, lengths: [2440], color: "#e2c892" },
    { id: "s-mdf16", kind: "sheet", name: "MDF 16", thickness: 16, width: 1220, lengths: [2440], color: "#b99a78" },
  ];
}

/**
 * The finishes a material can have. `color` is what picking the finish paints the
 * material. (What a finish adds to a store search is in stores.ts.)
 */
export const FINISHES: { id: Finish; label: string; color?: string }[] = [
  { id: "untreated", label: tk("Untreated") },
  { id: "treated", label: tk("Pressure-treated, green"), color: "#a7b089" },
  { id: "brown", label: tk("Pressure-treated, brown"), color: "#94694a" },
  { id: "painted", label: tk("Painted or stained") },
];

const PINE = "#d2a56c";
const PALE_SHEET = "#e2c892";

/** The colour a material takes when it is given a finish. */
export function finishColor(stock: Stock, finish: Finish): string {
  const preset = FINISHES.find((f) => f.id === finish)?.color;
  if (preset) return preset;
  // Painted keeps the colour it has, for the colour picker to change.
  if (finish === "painted") return stock.color;
  // Untreated goes back to the wood colour this size started with.
  return defaultStock().find((s) => s.id === stock.id)?.color ?? (stock.kind === "sheet" ? PALE_SHEET : PINE);
}

/** ", pressure-treated, green" to put after a material's name; nothing for untreated wood. */
export function finishNote(stock: Stock): string {
  const finish = FINISHES.find((f) => f.id === stock.finish && f.id !== "untreated");
  return finish ? `, ${t(finish.label).toLowerCase()}` : "";
}

/** A board size of the user's own, e.g. 45 × 25. The same size gets the same id in every project. */
export function customLumber(thickness: number, width: number): Stock {
  return { id: `c-${thickness}x${width}`, kind: "lumber", name: `${thickness} × ${width}`, thickness, width, lengths: LUMBER_LENGTHS, color: PINE };
}

/** Whether a stock size is one of the sizes every project starts with. */
export function isBuiltInStock(id: string): boolean {
  return defaultStock().some((s) => s.id === id);
}

export function stockLabel(stock: Stock): string {
  const name = stock.kind === "lumber" ? stock.name : `${stock.name} (${stock.width} × ${stock.lengths[0] ?? 0})`;
  return name + finishNote(stock);
}

/** The parts drawn in the 3D view: every part whose layer is not hidden. */
export function visibleParts(project: Project): Part[] {
  const hidden = new Set(project.layers.filter((l) => l.hidden).map((l) => l.id));
  return hidden.size === 0 ? project.parts : project.parts.filter((p) => !p.layerId || !hidden.has(p.layerId));
}

/** What a template makes: its parts, and the layers they are sorted into. */
export interface Built {
  parts: Part[];
  layers: Layer[];
}

/** Sorts generated parts into named layers, in the order given. A group without parts makes no layer. */
export function inLayers(groups: [name: string, parts: Part[]][]): Built {
  const built: Built = { parts: [], layers: [] };
  for (const [name, parts] of groups) {
    if (parts.length === 0) continue;
    const layer: Layer = { id: newId(), name };
    built.layers.push(layer);
    built.parts.push(...parts.map((part) => ({ ...part, layerId: layer.id })));
  }
  return built;
}

/** Layers about to join a project, renamed where it already has one of that name: a second "Roof" becomes "Roof 2". */
export function distinctLayers(existing: Layer[], incoming: Layer[]): Layer[] {
  const taken = new Set(existing.map((layer) => layer.name));
  return incoming.map((layer) => {
    let name = layer.name;
    for (let n = 2; taken.has(name); n++) name = `${layer.name} ${n}`;
    taken.add(name);
    return { ...layer, name };
  });
}

export function makePart(stock: Stock, fields: Partial<Part> = {}): Part {
  const sheet = stock.kind === "sheet";
  return {
    id: newId(),
    name: sheet ? t("Panel") : t("Board"),
    stockId: stock.id,
    length: 600,
    width: sheet ? 400 : stock.width,
    thickness: stock.thickness,
    position: [0, stock.thickness / 2, 0],
    rotation: [0, 0, 0],
    startCut: { miter: 0, bevel: 0 },
    endCut: { miter: 0, bevel: 0 },
    grainLock: sheet,
    done: false,
    ...fields,
  };
}

export function emptyProject(name: string): Project {
  return {
    id: newId(),
    name,
    parts: [],
    layers: [],
    stock: defaultStock(),
    kerf: 3,
    grid: 10,
    supplies: [],
    storeId: DEFAULT_STORE,
    products: {},
    joints: {},
    planDone: {},
    planNotes: [],
    updatedAt: Date.now(),
  };
}

const slots = (list: unknown): number[] =>
  Array.isArray(list) ? [...new Set(list.filter((slot): slot is number => Number.isInteger(slot) && slot >= 0 && slot <= 4))].sort() : [];

/**
 * The screws and nails placed on a joint, tidied: each slot once, a screw winning over a
 * nail in the same slot, and `fastener` in step with what is there. Reads the first shape
 * too, where a joint was all screws or all nails and its slots were kept in `spots`.
 */
export function placedFasteners(choice: Partial<JointChoice> & { spots?: unknown }): Pick<JointChoice, "screws" | "nails"> & Partial<Pick<JointChoice, "fastener">> {
  if (choice.fastener !== "screws" && choice.fastener !== "nails") return {};
  const old = slots(choice.spots);
  const screws = [...new Set([...slots(choice.screws), ...(choice.fastener === "screws" ? old : [])])].sort();
  const nails = [...new Set([...slots(choice.nails), ...(choice.fastener === "nails" ? old : [])])].filter((slot) => !screws.includes(slot)).sort();
  if (screws.length + nails.length === 0) return {};
  return { fastener: screws.length ? "screws" : "nails", ...(screws.length ? { screws } : {}), ...(nails.length ? { nails } : {}) };
}

const FASTENERS: FastenerId[] = ["screws", "nails", "angled", "bracket", "hanger", "dowels", "glue", "none"];

/** Accepts anything shaped roughly like a project and fills in what is missing. */
export function sanitizeProject(raw: unknown): Project | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<Project>;
  if (!Array.isArray(r.parts) || !Array.isArray(r.stock)) return null;
  const num = (v: unknown, fallback: number) => (typeof v === "number" && Number.isFinite(v) ? v : fallback);
  const vec = (v: unknown): [number, number, number] =>
    Array.isArray(v) && v.length === 3 ? [num(v[0], 0), num(v[1], 0), num(v[2], 0)] : [0, 0, 0];
  const cut = (v: unknown) => {
    const c = (v ?? {}) as { miter?: unknown; bevel?: unknown };
    return { miter: num(c.miter, 0), bevel: num(c.bevel, 0) };
  };

  const stock: Stock[] = r.stock
    .filter((s): s is Stock => !!s && typeof s === "object" && typeof (s as Stock).id === "string")
    .map((s) => ({
      id: s.id,
      kind: s.kind === "sheet" ? "sheet" : "lumber",
      name: String(s.name ?? t("Stock")).slice(0, 60),
      thickness: Math.max(1, num(s.thickness, 18)),
      width: Math.max(1, num(s.width, 95)),
      lengths: Array.isArray(s.lengths) ? s.lengths.map((l) => num(l, 0)).filter((l) => l > 0) : [2400],
      color: /^#[0-9a-f]{6}$/i.test(String(s.color)) ? String(s.color) : PINE,
      ...(FINISHES.some((f) => f.id === s.finish && f.id !== "untreated") ? { finish: s.finish } : {}),
      ...(typeof s.search === "string" && s.search.trim() ? { search: s.search.slice(0, 80) } : {}),
    }));
  if (stock.length === 0) return null;
  const ids = new Set(stock.map((s) => s.id));

  const layers: Layer[] = (Array.isArray(r.layers) ? r.layers : [])
    .filter((l): l is Layer => !!l && typeof l === "object" && typeof (l as Layer).id === "string")
    .slice(0, 200)
    .map((l) => ({
      id: l.id,
      name: String(l.name ?? t("Layer")).slice(0, 60),
      ...(l.hidden ? { hidden: true } : {}),
      ...(l.collapsed ? { collapsed: true } : {}),
    }));
  const layerIds = new Set(layers.map((l) => l.id));

  const parts: Part[] = r.parts
    .filter((p): p is Part => !!p && typeof p === "object" && ids.has((p as Part).stockId))
    .map((p) => ({
      id: typeof p.id === "string" ? p.id : newId(),
      name: String(p.name ?? t("Part")).slice(0, 60),
      stockId: p.stockId,
      length: Math.max(1, num(p.length, 600)),
      width: Math.max(1, num(p.width, 95)),
      thickness: Math.max(1, num(p.thickness, 18)),
      position: vec(p.position),
      rotation: vec(p.rotation),
      startCut: cut(p.startCut),
      endCut: cut(p.endCut),
      grainLock: !!p.grainLock,
      done: !!p.done,
      ...(typeof p.layerId === "string" && layerIds.has(p.layerId) ? { layerId: p.layerId } : {}),
    }));

  const supplies: Supply[] = (Array.isArray(r.supplies) ? r.supplies : [])
    .filter((x): x is Supply => !!x && typeof x === "object")
    .slice(0, 200)
    .map((x) => ({
      id: typeof x.id === "string" ? x.id : newId(),
      name: String(x.name ?? "").slice(0, 80),
      qty: Math.max(0, num(x.qty, 1)),
    }));

  // Keep only products for lines and stores that exist, on the store's own site.
  const lineKeys = new Set([...stock.map((x) => `stock:${x.id}`), ...supplies.map((x) => `supply:${x.id}`)]);
  const known = (key: string) => lineKeys.has(key) || /^hw:[a-z]+(:[0-9.x]+)?$/.test(key);
  const products: Project["products"] = {};
  const rawProducts = r.products && typeof r.products === "object" ? r.products : {};
  for (const [key, perStore] of Object.entries(rawProducts)) {
    if (!known(key) || !perStore || typeof perStore !== "object") continue;
    for (const store of STORES) {
      const link = (perStore as Record<string, Partial<ProductLink> | undefined>)[store.id];
      if (!link || typeof link !== "object") continue;
      const url = typeof link.url === "string" ? (cleanProductUrl(store, link.url) ?? "") : "";
      const price = typeof link.price === "number" && Number.isFinite(link.price) && link.price >= 0 ? link.price : null;
      const pack = typeof link.pack === "number" && Number.isFinite(link.pack) && link.pack > 1 ? Math.round(link.pack) : null;
      if (url || price !== null || pack) (products[key] ??= {})[store.id] = { url, price, ...(pack ? { pack } : {}) };
    }
  }

  // Joint choices and ticks only make sense for parts that are still there.
  const partIds = new Set(parts.map((p) => p.id));
  const joints: Project["joints"] = {};
  for (const [key, choice] of Object.entries(r.joints && typeof r.joints === "object" ? r.joints : {})) {
    const c = choice as Partial<JointChoice> | null;
    if (!c || !key.split("|").every((id) => partIds.has(id)) || !FASTENERS.includes(c.fastener as FastenerId)) continue;
    const qty = typeof c.qty === "number" && Number.isFinite(c.qty) && c.qty >= 1 ? Math.min(999, Math.round(c.qty)) : null;
    joints[key] = { fastener: c.fastener as FastenerId, ...(qty ? { qty } : {}), ...placedFasteners(c) };
  }
  const planDone: Project["planDone"] = {};
  for (const [key, done] of Object.entries(r.planDone && typeof r.planDone === "object" ? r.planDone : {})) {
    if (done === true && (key === "prep:hardware" || (key.startsWith("part:") && partIds.has(key.slice(5))))) planDone[key] = true;
  }
  const planNotes: PlanNote[] = (Array.isArray(r.planNotes) ? r.planNotes : [])
    .filter((x): x is PlanNote => !!x && typeof x === "object")
    .slice(0, 100)
    .map((x) => ({ id: typeof x.id === "string" ? x.id : newId(), text: String(x.text ?? "").slice(0, 200), done: !!x.done }));

  return {
    id: newId(),
    name: String(r.name ?? t("Imported project")).slice(0, 80),
    parts,
    // A layer lasts as long as it has parts.
    layers: layers.filter((l) => parts.some((p) => p.layerId === l.id)),
    stock,
    kerf: Math.max(0, num(r.kerf, 3)),
    grid: Math.max(0, num(r.grid, 10)),
    supplies,
    storeId: STORES.some((x) => x.id === r.storeId) ? String(r.storeId) : DEFAULT_STORE,
    products,
    joints,
    planDone,
    planNotes,
    updatedAt: Date.now(),
  };
}
