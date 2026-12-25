import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { JointChoice, Layer, Part, PlanNote, ProductLink, Project, Stock, Supply } from "./types";
import { partBounds, projectBounds } from "./lib/geometry";
import { customLumber, distinctLayers, emptyProject, makePart, newId, placedFasteners, type Built } from "./lib/stock";
import { DEFAULT_LANG, getLang, LANGS, setLang as applyLang, t, type Lang } from "./i18n";
import type { SnapGuide } from "./lib/snap";
import { cleanProductUrl, DEFAULT_STORE, storeById, STORES } from "./lib/stores";
import { buildTable } from "./lib/templates";

export type View = "design" | "cutlist" | "plan" | "shopping";
/** What dragging does in the 3D view: slide along the floor, lift, or (with the rings) rotate. */
/** What dragging or tapping in the 3D view does; "fasten" puts screws and nails where parts meet. */
export type MoveMode = "floor" | "height" | "rotate" | "fasten";
export type Tab = "parts" | "edit" | "stock";
export type Dialog = "projects" | "templates" | "shortcuts" | "commands" | "share" | null;

const HISTORY_LIMIT = 100;
const COALESCE_MS = 1200;

export interface State {
  projects: Record<string, Project>;
  currentId: string;
  selectedId: string | null;
  /** Parts selected together for a bulk action. Empty unless more than one is; then `selectedId` is null. */
  picked: string[];
  view: View;
  /** Which side panel shows; on a phone, which bottom-sheet tab. */
  tab: Tab;
  dialog: Dialog;
  moveMode: MoveMode;
  /** What the fasten mode puts in. */
  fastenWith: "screws" | "nails";
  showDims: boolean;
  /** Stock the next "Add part" uses; empty means the first in the list. */
  addStockId: string;
  toast: string | null;
  /** Current tutorial step, or null when the tutorial is not running. */
  tourStep: number | null;
  /** True once the tutorial has been finished or skipped. */
  tourDone: boolean;
  /** Shortcut overrides: command id → key combo, or null for unbound. */
  keymap: Record<string, string | null>;
  /** Sizes of the user's own that every new project starts with, on top of the built-in ones. */
  myStock: Stock[];
  lang: Lang;
  past: Project[];
  future: Project[];
  /** Bumped whenever the 3D view should re-frame the whole project. */
  fitTick: number;
  /** Alignment lines shown while a part is being dragged. */
  guides: SnapGuide[];
  /** The end of the selected part whose cut is being edited, to point it out in the 3D view. */
  endHint: "start" | "end" | null;

  setView(view: View): void;
  setTab(tab: Tab): void;
  openDialog(dialog: Dialog): void;
  setMoveMode(mode: MoveMode): void;
  setFastenWith(kind: "screws" | "nails"): void;
  /** Puts a screw or nail (whichever `fastenWith` is) in a slot of a joint, or takes out the one that is there. */
  toggleFastener(jointKey: string, slot: number): void;
  toggleDims(): void;
  setAddStockId(id: string): void;
  select(id: string | null): void;
  /** Select exactly these parts: none, one (as `select` would, but staying on the current tab) or several. */
  selectMany(ids: string[]): void;
  notify(message: string): void;
  requestFit(): void;
  setGuides(guides: SnapGuide[]): void;
  setEndHint(end: "start" | "end" | null): void;
  startTour(): void;
  setTourStep(step: number): void;
  endTour(): void;
  setKey(commandId: string, combo: string | null): void;
  resetKey(commandId: string): void;
  resetKeys(): void;
  setLang(lang: Lang): void;

  /** Record an undo step now; follow with `updatePart(..., { history: false })` while dragging. */
  checkpoint(): void;
  undo(): void;
  redo(): void;

  addPart(stockId: string): void;
  /**
   * Add a board of a size typed in by hand. The size joins this project's materials
   * (unless it is there already) and, with `keep`, every new project's too.
   */
  addCustomPart(thickness: number, width: number, keep: boolean): void;
  /** Start new projects with this size, or stop doing so. */
  keepStock(stock: Stock, keep: boolean): void;
  /** Adds what a template made: its parts in their layers, along with any stock they are cut from that the project lacks. */
  addParts(built: Built, stock?: Stock[]): void;
  updatePart(id: string, patch: Partial<Part>, opts?: { history?: boolean; coalesce?: string }): void;
  /** Change several parts at once: part id → the fields to change. */
  updateParts(patches: Record<string, Partial<Part>>, opts?: { history?: boolean; coalesce?: string }): void;
  setPartStock(id: string, stockId: string): void;
  duplicatePart(id: string): void;
  /**
   * For dragging out a copy: leaves a twin where the part stands, which keeps the
   * part's ticks and joint choices, so the part itself can be dragged away as the new one.
   */
  leaveCopy(id: string): void;
  removePart(id: string): void;
  /** Remove several parts as one undo step. */
  removeParts(ids: string[]): void;
  toggleDone(ids: string[], done: boolean): void;

  /** Put these parts in a new layer, and return its id. */
  groupParts(ids: string[]): string;
  /** Move parts into a layer, or out of any layer with null. */
  setLayer(ids: string[], layerId: string | null): void;
  updateLayer(id: string, patch: Partial<Omit<Layer, "id">>): void;
  /** Take a layer away; its parts stay, in no layer. */
  removeLayer(id: string): void;

  updateProject(patch: Partial<Pick<Project, "name" | "kerf" | "grid">>): void;
  addStock(kind: Stock["kind"]): void;
  updateStock(id: string, patch: Partial<Stock>): void;
  removeStock(id: string): void;

  setStore(storeId: string): void;
  /** Pin a product page and/or price to a shopping line at one store. */
  setProduct(lineKey: string, storeId: string, patch: Partial<ProductLink>): void;
  addSupply(): void;
  updateSupply(id: string, patch: Partial<Supply>): void;
  removeSupply(id: string): void;

  /** Choose how a joint is fixed; null goes back to Woody's suggestion. */
  setJoint(key: string, choice: JointChoice | null): void;
  setPlanDone(key: string, done: boolean): void;
  addPlanNote(): void;
  updatePlanNote(id: string, patch: Partial<PlanNote>): void;
  removePlanNote(id: string): void;

  newProject(): void;
  openProject(id: string): void;
  deleteProject(id: string): void;
  importProject(project: Project): void;
}

/** Whether two projects are the same build, whatever their ids and dates. */
function sameBuild(a: Project, b: Project): boolean {
  const bare = (p: Project) => JSON.stringify({ ...p, id: "", updatedAt: 0, parts: p.parts.map((part) => ({ ...part, id: "" })) });
  return bare(a) === bare(b);
}

function starterProject(): Project {
  const project = emptyProject(t("Workbench"));
  const stock = (id: string) => project.stock.find((s) => s.id === id)!;
  const table = buildTable({
    length: 1500,
    width: 700,
    height: 900,
    overhang: 30,
    stretchers: true,
    legStock: stock("l-45x95"),
    railStock: stock("l-45x95"),
    topStock: stock("s-ply18"),
  });
  project.parts = table.parts;
  project.layers = table.layers;
  return project;
}

/** A layer lasts as long as it has parts: drop the ones that were just emptied. */
function withoutEmptyLayers(p: Project): Project {
  const used = new Set(p.parts.map((part) => part.layerId));
  return p.layers.every((l) => used.has(l.id)) ? p : { ...p, layers: p.layers.filter((l) => used.has(l.id)) };
}

/** Projects saved by an older version lack the newer fields. */
function upgradeProject(p: Project): Project {
  return {
    ...p,
    layers: p.layers ?? [],
    supplies: p.supplies ?? [],
    storeId: STORES.some((s) => s.id === p.storeId) ? p.storeId : DEFAULT_STORE,
    products: p.products ?? {},
    // Joints saved when a joint was all screws or all nails kept their slots under another name.
    joints: Object.fromEntries(
      Object.entries(p.joints ?? {}).map(([key, choice]) => {
        const { spots: _spots, screws: _screws, nails: _nails, ...rest } = choice as JointChoice & { spots?: number[] };
        return [key, { ...rest, ...placedFasteners(choice) }];
      }),
    ),
    planDone: p.planDone ?? {},
    planNotes: p.planNotes ?? [],
  };
}

let lastCoalesce = { key: "", at: 0 };
/** The projects the store starts with, so `merge` can tell that nothing has replaced them yet. */
let initialProjects: State["projects"] | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

export const useStore = create<State>()(
  persist(
    (set, get) => {
      /** Replace the current project, optionally recording an undo step. */
      const mutate = (fn: (p: Project) => Project, opts: { history?: boolean; coalesce?: string } = {}) => {
        const state = get();
        const current = state.projects[state.currentId];
        const next = { ...fn(current), updatedAt: Date.now() };
        let { past, future } = state;
        if (opts.history !== false) {
          const now = Date.now();
          const merge = !!opts.coalesce && opts.coalesce === lastCoalesce.key && now - lastCoalesce.at < COALESCE_MS;
          lastCoalesce = { key: opts.coalesce ?? "", at: now };
          if (!merge) past = [...past, current].slice(-HISTORY_LIMIT);
          future = [];
        }
        set({ projects: { ...state.projects, [state.currentId]: next }, past, future });
      };

      const mapParts = (fn: (part: Part) => Part) => (p: Project) => ({ ...p, parts: p.parts.map(fn) });

      /** A spot beside the existing parts, resting on the floor. */
      const freeSpot = (project: Project, part: Part): Part["position"] => {
        const bounds = projectBounds(project.parts);
        if (!bounds) return [0, part.thickness / 2, 0];
        const centreX = (bounds.min[0] + bounds.max[0]) / 2;
        return [Math.round(centreX), part.thickness / 2, Math.round(bounds.max[2] + 100 + part.width / 2)];
      };

      const first = starterProject();
      initialProjects = { [first.id]: first };

      return {
        projects: initialProjects,
        currentId: first.id,
        selectedId: null, picked: [],
        view: "design",
        tab: "parts",
        dialog: null,
        moveMode: "floor",
        fastenWith: "screws",
        showDims: true,
        addStockId: "",
        toast: null,
        tourStep: null,
        tourDone: false,
        keymap: {},
        myStock: [],
        lang: DEFAULT_LANG,
        past: [],
        future: [],
        fitTick: 0,
        guides: [],
        endHint: null,

        setView: (view) => set({ view }),
        setTab: (tab) => set({ tab }),
        openDialog: (dialog) => set({ dialog }),
        setMoveMode: (moveMode) => set({ moveMode }),
        setFastenWith: (fastenWith) => set({ fastenWith }),
        toggleFastener: (key, slot) => {
          const kind = get().fastenWith;
          mutate((p) => {
            const { [key]: old, ...rest } = p.joints;
            const had = old ? placedFasteners(old) : {};
            const now = { screws: had.screws ?? [], nails: had.nails ?? [] };
            if (now.screws.includes(slot) || now.nails.includes(slot)) {
              now.screws = now.screws.filter((s) => s !== slot);
              now.nails = now.nails.filter((s) => s !== slot);
            } else {
              // A spot keeps the kind it was given: a joint can hold both screws and nails.
              now[kind] = [...now[kind], slot].sort();
            }
            const placed = placedFasteners({ fastener: now.screws.length ? "screws" : "nails", ...now });
            // Taking out the last one hands the joint back to Woody's suggestion.
            if (!placed.fastener) return { ...p, joints: rest };
            return { ...p, joints: { ...rest, [key]: placed as JointChoice } };
          });
        },
        toggleDims: () => set({ showDims: !get().showDims }),
        setAddStockId: (addStockId) => set({ addStockId }),
        // Picking a part brings up its editor, which on a phone is its own tab.
        select: (selectedId) => set(selectedId ? { selectedId, picked: [], tab: "edit" } : { selectedId, picked: [] }),
        selectMany: (ids) => set(ids.length > 1 ? { selectedId: null, picked: ids } : { selectedId: ids[0] ?? null, picked: [] }),
        notify: (toast) => {
          set({ toast });
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => set({ toast: null }), 2600);
        },
        requestFit: () => set({ fitTick: get().fitTick + 1 }),
        setEndHint: (endHint) => {
          if (endHint !== get().endHint) set({ endHint });
        },
        setGuides: (guides) => {
          if (guides.length || get().guides.length) set({ guides });
        },
        startTour: () => set({ tourStep: 0, dialog: null }),
        setTourStep: (tourStep) => set({ tourStep }),
        endTour: () => set({ tourStep: null, tourDone: true }),
        setKey: (commandId, combo) => set({ keymap: { ...get().keymap, [commandId]: combo } }),
        resetKey: (commandId) => {
          const { [commandId]: _dropped, ...keymap } = get().keymap;
          set({ keymap });
        },
        resetKeys: () => set({ keymap: {} }),
        setLang: (lang) => {
          // The sample workbench has names in the language it was made in. While nobody has
          // changed it, name it again in the new language instead of leaving it half translated.
          const state = get();
          const ids = Object.keys(state.projects);
          const untouched = ids.length === 1 && sameBuild(state.projects[ids[0]], starterProject());
          applyLang(lang);
          if (!untouched) return set({ lang });
          // Same parts with the same ids, so the 3D view and the selection stay as they are.
          const fresh = starterProject();
          const sample = state.projects[ids[0]];
          const renamed = { ...sample, name: fresh.name, parts: sample.parts.map((part, i) => ({ ...part, name: fresh.parts[i].name })) };
          set({ lang, projects: { [sample.id]: renamed } });
        },

        checkpoint: () => {
          const state = get();
          lastCoalesce = { key: "", at: 0 };
          set({ past: [...state.past, state.projects[state.currentId]].slice(-HISTORY_LIMIT), future: [] });
        },
        undo: () => {
          const state = get();
          const previous = state.past[state.past.length - 1];
          if (!previous) return;
          lastCoalesce = { key: "", at: 0 };
          const current = state.projects[state.currentId];
          set({
            projects: { ...state.projects, [state.currentId]: previous },
            past: state.past.slice(0, -1),
            future: [current, ...state.future],
            selectedId: previous.parts.some((p) => p.id === state.selectedId) ? state.selectedId : null,
            picked: [],
          });
        },
        redo: () => {
          const state = get();
          const next = state.future[0];
          if (!next) return;
          const current = state.projects[state.currentId];
          set({
            projects: { ...state.projects, [state.currentId]: next },
            past: [...state.past, current],
            future: state.future.slice(1),
            selectedId: next.parts.some((p) => p.id === state.selectedId) ? state.selectedId : null,
            picked: [],
          });
        },

        addPart: (stockId) => {
          const project = get().projects[get().currentId];
          const stock = project.stock.find((s) => s.id === stockId);
          if (!stock) return;
          const part = makePart(stock);
          part.position = freeSpot(project, part);
          mutate((p) => ({ ...p, parts: [...p.parts, part] }));
          get().select(part.id);
        },
        addCustomPart: (thickness, width, keep) => {
          const project = get().projects[get().currentId];
          // 45 × 25 and 25 × 45 are the same timber: use the size if the project has it either way round.
          const same = (s: Stock) =>
            s.kind === "lumber" && !s.finish && ((s.thickness === thickness && s.width === width) || (s.thickness === width && s.width === thickness));
          const made = customLumber(thickness, width);
          const stock = project.stock.find(same) ?? (project.stock.some((s) => s.id === made.id) ? { ...made, id: newId() } : made);
          const fresh = !project.stock.includes(stock);
          const part = makePart(stock);
          part.position = freeSpot(project, part);
          mutate((p) => ({ ...p, stock: fresh ? [...p.stock, stock] : p.stock, parts: [...p.parts, part] }));
          if (keep) get().keepStock(stock, true);
          set({ addStockId: stock.id });
          get().select(part.id);
        },
        keepStock: (stock, keep) => {
          const others = get().myStock.filter((s) => s.id !== stock.id);
          set({ myStock: keep ? [...others, stock] : others });
        },
        addParts: ({ parts, layers }, stock = []) => {
          if (parts.length === 0) return;
          const project = get().projects[get().currentId];
          const existing = projectBounds(project.parts);
          const incoming = projectBounds(parts)!;
          // Generated assemblies are centred on the origin; move them clear of what is there.
          const shift = existing ? Math.round(existing.max[2] + 200 - incoming.min[2]) : 0;
          const placed = parts.map((part) => ({
            ...part,
            position: [part.position[0], part.position[1], part.position[2] + shift] as Part["position"],
          }));
          const fresh = stock.filter((s) => parts.some((part) => part.stockId === s.id) && !project.stock.some((own) => own.id === s.id));
          mutate((p) => ({ ...p, stock: fresh.length ? [...p.stock, ...fresh] : p.stock, layers: [...p.layers, ...distinctLayers(p.layers, layers)], parts: [...p.parts, ...placed] }));
          set({ selectedId: null, picked: [], fitTick: get().fitTick + 1 });
        },
        updatePart: (id, patch, opts) => mutate(mapParts((part) => (part.id === id ? { ...part, ...patch } : part)), opts),
        updateParts: (patches, opts) => mutate(mapParts((part) => (patches[part.id] ? { ...part, ...patches[part.id] } : part)), opts),
        setPartStock: (id, stockId) => {
          const stock = get().projects[get().currentId].stock.find((s) => s.id === stockId);
          if (!stock) return;
          mutate(
            mapParts((part) => {
              if (part.id !== id) return part;
              const sheet = stock.kind === "sheet";
              return {
                ...part,
                stockId,
                thickness: stock.thickness,
                width: sheet ? part.width : stock.width,
                grainLock: sheet ? part.grainLock : false,
              };
            }),
          );
        },
        duplicatePart: (id) => {
          const project = get().projects[get().currentId];
          const source = project.parts.find((p) => p.id === id);
          if (!source) return;
          // Set the copy down right beside the original, clear of it along Z.
          const box = partBounds(source);
          const copy: Part = {
            ...source,
            id: newId(),
            done: false,
            position: [source.position[0], source.position[1], source.position[2] + Math.ceil(box.max[2] - box.min[2]) + 50],
          };
          mutate((p) => ({ ...p, parts: [...p.parts, copy] }));
          get().select(copy.id);
        },
        leaveCopy: (id) => {
          const stay = newId();
          const swap = (key: string) => key.split(/([|:])/).map((bit) => (bit === id ? stay : bit)).join("");
          const rekey = <T,>(record: Record<string, T>) => Object.fromEntries(Object.entries(record).map(([k, v]) => [swap(k), v]));
          mutate(
            (p) => ({
              ...p,
              parts: p.parts.flatMap((part) => (part.id === id ? [{ ...part, id: stay }, { ...part, done: false }] : [part])),
              joints: rekey(p.joints),
              planDone: rekey(p.planDone),
            }),
            { history: false },
          );
        },
        removePart: (id) => get().removeParts([id]),
        removeParts: (ids) => {
          const gone = new Set(ids);
          mutate((p) => withoutEmptyLayers({ ...p, parts: p.parts.filter((part) => !gone.has(part.id)) }));
          get().selectMany(selectedIds(get()).filter((id) => !gone.has(id)));
        },
        toggleDone: (ids, done) =>
          mutate(mapParts((part) => (ids.includes(part.id) ? { ...part, done } : part)), { history: false }),

        groupParts: (ids) => {
          const id = newId();
          const taken = new Set(get().projects[get().currentId].layers.map((l) => l.name));
          let n = taken.size + 1;
          while (taken.has(t("Layer {n}", { n }))) n++;
          mutate((p) =>
            withoutEmptyLayers({
              ...p,
              layers: [...p.layers, { id, name: t("Layer {n}", { n }) }],
              parts: p.parts.map((part) => (ids.includes(part.id) ? { ...part, layerId: id } : part)),
            }),
          );
          return id;
        },
        setLayer: (ids, layerId) =>
          mutate((p) =>
            withoutEmptyLayers({
              ...p,
              parts: p.parts.map((part) => {
                if (!ids.includes(part.id)) return part;
                const { layerId: _old, ...bare } = part;
                return layerId ? { ...bare, layerId } : bare;
              }),
            }),
          ),
        updateLayer: (id, patch) => {
          // Showing, hiding and folding are not edits to undo; a new name is.
          const edit = "name" in patch;
          mutate((p) => ({ ...p, layers: p.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }), edit ? { coalesce: `layer:${id}` } : { history: false });
          // Parts that are no longer drawn cannot stay selected.
          if (patch.hidden) {
            const parts = get().projects[get().currentId].parts;
            get().selectMany(selectedIds(get()).filter((partId) => parts.find((p) => p.id === partId)?.layerId !== id));
          }
        },
        removeLayer: (id) =>
          mutate((p) => ({
            ...p,
            layers: p.layers.filter((l) => l.id !== id),
            parts: p.parts.map((part) => {
              if (part.layerId !== id) return part;
              const { layerId: _old, ...bare } = part;
              return bare;
            }),
          })),

        updateProject: (patch) => mutate((p) => ({ ...p, ...patch }), { coalesce: `project:${Object.keys(patch).join()}` }),
        addStock: (kind) => {
          const stock: Stock =
            kind === "sheet"
              ? { id: newId(), kind, name: t("New sheet"), thickness: 18, width: 1220, lengths: [2440], color: "#e2c892" }
              : { id: newId(), kind, name: t("New board"), thickness: 21, width: 95, lengths: [2400, 3600, 4800], color: "#d2a56c" };
          mutate((p) => ({ ...p, stock: [...p.stock, stock] }));
        },
        updateStock: (id, patch) => {
          mutate(
            (p) => {
              const stock = p.stock.map((s) => (s.id === id ? { ...s, ...patch } : s));
              const updated = stock.find((s) => s.id === id)!;
              // Parts take their cross-section from the stock they are cut from.
              const parts = p.parts.map((part) =>
                part.stockId !== id
                  ? part
                  : {
                      ...part,
                      thickness: updated.thickness,
                      width: updated.kind === "lumber" ? updated.width : part.width,
                    },
              );
              return { ...p, stock, parts };
            },
            { coalesce: `stock:${id}:${Object.keys(patch).join()}` },
          );
          // A size kept for new projects follows the changes made to it here.
          const updated = get().projects[get().currentId].stock.find((s) => s.id === id);
          if (updated && get().myStock.some((s) => s.id === id)) get().keepStock(updated, true);
        },
        removeStock: (id) => {
          const project = get().projects[get().currentId];
          if (project.parts.some((p) => p.stockId === id) || project.stock.length <= 1) return;
          mutate((p) => ({ ...p, stock: p.stock.filter((s) => s.id !== id) }));
        },

        setStore: (storeId) => mutate((p) => ({ ...p, storeId: storeById(storeId).id }), { history: false }),
        setProduct: (lineKey, storeId, patch) =>
          mutate(
            (p) => {
              const store = storeById(storeId);
              const current = p.products[lineKey]?.[store.id] ?? { url: "", price: null };
              const next: ProductLink = { ...current, ...patch };
              if (patch.url !== undefined) next.url = cleanProductUrl(store, patch.url) ?? "";
              if (!next.pack || next.pack <= 1) delete next.pack;
              const { [store.id]: _old, ...others } = p.products[lineKey] ?? {};
              const perStore = next.url || next.price !== null || next.pack ? { ...others, [store.id]: next } : others;
              const { [lineKey]: _line, ...rest } = p.products;
              return { ...p, products: Object.keys(perStore).length ? { ...rest, [lineKey]: perStore } : rest };
            },
            { coalesce: `product:${lineKey}:${storeId}` },
          ),
        setJoint: (key, choice) =>
          mutate(
            (p) => {
              const { [key]: _old, ...rest } = p.joints;
              return { ...p, joints: choice ? { ...rest, [key]: choice } : rest };
            },
            { coalesce: `joint:${key}` },
          ),
        setPlanDone: (key, done) =>
          mutate((p) => {
            const { [key]: _old, ...rest } = p.planDone;
            return { ...p, planDone: done ? { ...rest, [key]: true } : rest };
          }),
        addPlanNote: () => mutate((p) => ({ ...p, planNotes: [...p.planNotes, { id: newId(), text: "", done: false }] })),
        updatePlanNote: (id, patch) =>
          mutate((p) => ({ ...p, planNotes: p.planNotes.map((n) => (n.id === id ? { ...n, ...patch } : n)) }), { coalesce: `note:${id}` }),
        removePlanNote: (id) => mutate((p) => ({ ...p, planNotes: p.planNotes.filter((n) => n.id !== id) })),
        addSupply: () => mutate((p) => ({ ...p, supplies: [...p.supplies, { id: newId(), name: "", qty: 1 }] })),
        updateSupply: (id, patch) =>
          mutate((p) => ({ ...p, supplies: p.supplies.map((x) => (x.id === id ? { ...x, ...patch } : x)) }), {
            coalesce: `supply:${id}:${Object.keys(patch).join()}`,
          }),
        removeSupply: (id) =>
          mutate((p) => {
            const { [`supply:${id}`]: _gone, ...products } = p.products;
            return { ...p, supplies: p.supplies.filter((x) => x.id !== id), products };
          }),

        newProject: () => {
          const project = emptyProject(t("Untitled project"));
          project.stock = [...project.stock, ...get().myStock.filter((mine) => !project.stock.some((s) => s.id === mine.id))];
          set((s) => ({
            projects: { ...s.projects, [project.id]: project },
            currentId: project.id,
            selectedId: null, picked: [],
            past: [],
            future: [],
            view: "design",
          }));
        },
        openProject: (id) => {
          if (!get().projects[id]) return;
          set({ currentId: id, selectedId: null, picked: [], past: [], future: [] });
        },
        deleteProject: (id) => {
          const { [id]: _removed, ...rest } = get().projects;
          const remaining = Object.values(rest).sort((a, b) => b.updatedAt - a.updatedAt);
          if (remaining.length === 0) {
            const project = emptyProject(t("Untitled project"));
            set({ projects: { [project.id]: project }, currentId: project.id, selectedId: null, picked: [], past: [], future: [] });
            return;
          }
          const stay = get().currentId !== id;
          set({
            projects: rest,
            currentId: stay ? get().currentId : remaining[0].id,
            ...(stay ? {} : { selectedId: null, picked: [], past: [], future: [] }),
          });
        },
        importProject: (project) => {
          set((s) => ({
            projects: { ...s.projects, [project.id]: project },
            currentId: project.id,
            selectedId: null, picked: [],
            past: [],
            future: [],
            view: "design",
          }));
        },
      };
    },
    {
      name: "woody",
      version: 1,
      partialize: (s) => ({ projects: s.projects, currentId: s.currentId, tourDone: s.tourDone, keymap: s.keymap, myStock: s.myStock, lang: s.lang }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<Pick<State, "projects" | "currentId" | "tourDone" | "keymap" | "myStock" | "lang">> | undefined;
        const lang = LANGS.some((l) => l.id === saved?.lang) ? saved!.lang! : DEFAULT_LANG;
        const builtIn = getLang();
        applyLang(lang);
        if (!saved?.projects || Object.keys(saved.projects).length === 0) {
          // The starter project was named before the saved language was known: name it again if that differs.
          if (lang === builtIn || current.projects !== initialProjects) return { ...current, lang };
          const first = starterProject();
          return { ...current, projects: { [first.id]: first }, currentId: first.id, lang };
        }
        const projects = Object.fromEntries(Object.entries(saved.projects).map(([id, p]) => [id, upgradeProject(p)]));
        const currentId = saved.currentId && projects[saved.currentId] ? saved.currentId : Object.keys(projects)[0];
        const myStock = (Array.isArray(saved.myStock) ? saved.myStock : []).filter((x) => x && typeof x.id === "string");
        return { ...current, projects, currentId, tourDone: !!saved.tourDone, keymap: saved.keymap ?? {}, myStock, lang };
      },
    },
  ),
);

export function useProject(): Project {
  return useStore((s) => s.projects[s.currentId]);
}

/**
 * The current language. Text is looked up while rendering, so a component that caches
 * translated text (in `useMemo`) lists this as a dependency to refresh it on a switch.
 */
export function useLang(): Lang {
  return useStore((s) => s.lang);
}

/** The ids of every selected part: the one being edited, or the several picked for a bulk action. */
export function selectedIds(s: State): string[] {
  if (s.picked.length > 1) {
    const parts = s.projects[s.currentId].parts;
    return s.picked.filter((id) => parts.some((p) => p.id === id));
  }
  return s.selectedId ? [s.selectedId] : [];
}

export function useSelectedPart(): Part | null {
  return useStore((s) => s.projects[s.currentId].parts.find((p) => p.id === s.selectedId) ?? null);
}
