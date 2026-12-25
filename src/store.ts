import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Part, ProductLink, Project, Stock, Supply } from "./types";
import { partBounds, projectBounds } from "./lib/geometry";
import { emptyProject, makePart, newId } from "./lib/stock";
import { cleanProductUrl, DEFAULT_STORE, storeById, STORES } from "./lib/stores";
import { buildTable } from "./lib/templates";

export type View = "design" | "cutlist" | "shopping";
export type MoveMode = "floor" | "height";
export type Tab = "parts" | "edit" | "stock";
export type Dialog = "projects" | "templates" | "shortcuts" | "commands" | null;

const HISTORY_LIMIT = 100;
const COALESCE_MS = 1200;

export interface State {
  projects: Record<string, Project>;
  currentId: string;
  selectedId: string | null;
  view: View;
  /** Which side panel shows; on a phone, which bottom-sheet tab. */
  tab: Tab;
  dialog: Dialog;
  moveMode: MoveMode;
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
  past: Project[];
  future: Project[];
  /** Bumped whenever the 3D view should re-frame the whole project. */
  fitTick: number;

  setView(view: View): void;
  setTab(tab: Tab): void;
  openDialog(dialog: Dialog): void;
  setMoveMode(mode: MoveMode): void;
  toggleDims(): void;
  setAddStockId(id: string): void;
  select(id: string | null): void;
  notify(message: string): void;
  requestFit(): void;
  startTour(): void;
  setTourStep(step: number): void;
  endTour(): void;
  setKey(commandId: string, combo: string | null): void;
  resetKey(commandId: string): void;
  resetKeys(): void;

  /** Record an undo step now; follow with `updatePart(..., { history: false })` while dragging. */
  checkpoint(): void;
  undo(): void;
  redo(): void;

  addPart(stockId: string): void;
  addParts(parts: Part[]): void;
  updatePart(id: string, patch: Partial<Part>, opts?: { history?: boolean; coalesce?: string }): void;
  setPartStock(id: string, stockId: string): void;
  duplicatePart(id: string): void;
  removePart(id: string): void;
  toggleDone(ids: string[], done: boolean): void;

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

  newProject(): void;
  openProject(id: string): void;
  deleteProject(id: string): void;
  importProject(project: Project): void;
}

function starterProject(): Project {
  const project = emptyProject("Workbench");
  const stock = (id: string) => project.stock.find((s) => s.id === id)!;
  project.parts = buildTable({
    length: 1500,
    width: 700,
    height: 900,
    overhang: 30,
    stretchers: true,
    legStock: stock("l-45x95"),
    railStock: stock("l-45x95"),
    topStock: stock("s-ply18"),
  });
  return project;
}

/** Projects saved by an older version lack the newer fields. */
function upgradeProject(p: Project): Project {
  return {
    ...p,
    supplies: p.supplies ?? [],
    storeId: STORES.some((s) => s.id === p.storeId) ? p.storeId : DEFAULT_STORE,
    products: p.products ?? {},
  };
}

let lastCoalesce = { key: "", at: 0 };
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

      return {
        projects: { [first.id]: first },
        currentId: first.id,
        selectedId: null,
        view: "design",
        tab: "parts",
        dialog: null,
        moveMode: "floor",
        showDims: true,
        addStockId: "",
        toast: null,
        tourStep: null,
        tourDone: false,
        keymap: {},
        past: [],
        future: [],
        fitTick: 0,

        setView: (view) => set({ view }),
        setTab: (tab) => set({ tab }),
        openDialog: (dialog) => set({ dialog }),
        setMoveMode: (moveMode) => set({ moveMode }),
        toggleDims: () => set({ showDims: !get().showDims }),
        setAddStockId: (addStockId) => set({ addStockId }),
        // Picking a part brings up its editor, which on a phone is its own tab.
        select: (selectedId) => set(selectedId ? { selectedId, tab: "edit" } : { selectedId }),
        notify: (toast) => {
          set({ toast });
          clearTimeout(toastTimer);
          toastTimer = setTimeout(() => set({ toast: null }), 2600);
        },
        requestFit: () => set({ fitTick: get().fitTick + 1 }),
        startTour: () => set({ tourStep: 0, dialog: null }),
        setTourStep: (tourStep) => set({ tourStep }),
        endTour: () => set({ tourStep: null, tourDone: true }),
        setKey: (commandId, combo) => set({ keymap: { ...get().keymap, [commandId]: combo } }),
        resetKey: (commandId) => {
          const { [commandId]: _dropped, ...keymap } = get().keymap;
          set({ keymap });
        },
        resetKeys: () => set({ keymap: {} }),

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
        addParts: (parts) => {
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
          mutate((p) => ({ ...p, parts: [...p.parts, ...placed] }));
          set({ selectedId: null, fitTick: get().fitTick + 1 });
        },
        updatePart: (id, patch, opts) => mutate(mapParts((part) => (part.id === id ? { ...part, ...patch } : part)), opts),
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
        removePart: (id) => {
          mutate((p) => ({ ...p, parts: p.parts.filter((part) => part.id !== id) }));
          if (get().selectedId === id) set({ selectedId: null });
        },
        toggleDone: (ids, done) =>
          mutate(mapParts((part) => (ids.includes(part.id) ? { ...part, done } : part)), { history: false }),

        updateProject: (patch) => mutate((p) => ({ ...p, ...patch }), { coalesce: `project:${Object.keys(patch).join()}` }),
        addStock: (kind) => {
          const stock: Stock =
            kind === "sheet"
              ? { id: newId(), kind, name: "New sheet", thickness: 18, width: 1220, lengths: [2440], color: "#e2c892" }
              : { id: newId(), kind, name: "New board", thickness: 21, width: 95, lengths: [2400, 3600, 4800], color: "#d2a56c" };
          mutate((p) => ({ ...p, stock: [...p.stock, stock] }));
        },
        updateStock: (id, patch) =>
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
          ),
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
              const { [store.id]: _old, ...others } = p.products[lineKey] ?? {};
              const perStore = next.url || next.price !== null ? { ...others, [store.id]: next } : others;
              const { [lineKey]: _line, ...rest } = p.products;
              return { ...p, products: Object.keys(perStore).length ? { ...rest, [lineKey]: perStore } : rest };
            },
            { coalesce: `product:${lineKey}:${storeId}` },
          ),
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
          const project = emptyProject("Untitled project");
          set((s) => ({
            projects: { ...s.projects, [project.id]: project },
            currentId: project.id,
            selectedId: null,
            past: [],
            future: [],
            view: "design",
          }));
        },
        openProject: (id) => {
          if (!get().projects[id]) return;
          set({ currentId: id, selectedId: null, past: [], future: [] });
        },
        deleteProject: (id) => {
          const { [id]: _removed, ...rest } = get().projects;
          const remaining = Object.values(rest).sort((a, b) => b.updatedAt - a.updatedAt);
          if (remaining.length === 0) {
            const project = emptyProject("Untitled project");
            set({ projects: { [project.id]: project }, currentId: project.id, selectedId: null, past: [], future: [] });
            return;
          }
          const stay = get().currentId !== id;
          set({
            projects: rest,
            currentId: stay ? get().currentId : remaining[0].id,
            ...(stay ? {} : { selectedId: null, past: [], future: [] }),
          });
        },
        importProject: (project) => {
          set((s) => ({
            projects: { ...s.projects, [project.id]: project },
            currentId: project.id,
            selectedId: null,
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
      partialize: (s) => ({ projects: s.projects, currentId: s.currentId, tourDone: s.tourDone, keymap: s.keymap }),
      merge: (persisted, current) => {
        const saved = persisted as Partial<Pick<State, "projects" | "currentId" | "tourDone" | "keymap">> | undefined;
        if (!saved?.projects || Object.keys(saved.projects).length === 0) return current;
        const projects = Object.fromEntries(Object.entries(saved.projects).map(([id, p]) => [id, upgradeProject(p)]));
        const currentId = saved.currentId && projects[saved.currentId] ? saved.currentId : Object.keys(projects)[0];
        return { ...current, projects, currentId, tourDone: !!saved.tourDone, keymap: saved.keymap ?? {} };
      },
    },
  ),
);

export function useProject(): Project {
  return useStore((s) => s.projects[s.currentId]);
}

export function useSelectedPart(): Part | null {
  return useStore((s) => s.projects[s.currentId].parts.find((p) => p.id === s.selectedId) ?? null);
}
