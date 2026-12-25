/** All lengths are millimetres, all angles degrees. */
export type Vec3 = [number, number, number];

/**
 * An angled cut on one end of a board, as you would set it on a mitre saw.
 * - miter: the saw table angle, a cut across the width as seen on the face.
 * - bevel: the blade tilt, a cut through the thickness.
 * The sign picks which edge keeps the full length (the long point):
 * positive miter → the +Z edge, positive bevel → the top (+Y) face.
 */
export interface EndCut {
  miter: number;
  bevel: number;
}

/**
 * A single piece of wood. Local axes: X = length, Y = thickness, Z = width.
 * `length` is always the long-point length, i.e. what you cut the blank to.
 */
export interface Part {
  id: string;
  name: string;
  stockId: string;
  length: number;
  width: number;
  thickness: number;
  /** Centre of the board's uncut bounding box, world space. */
  position: Vec3;
  /** Euler angles, XYZ order. */
  rotation: Vec3;
  startCut: EndCut;
  endCut: EndCut;
  /** Sheet parts only: keep the part's length along the sheet's length. */
  grainLock: boolean;
  /** Ticked off in the workshop. */
  done: boolean;
  /** The layer the part is grouped into, if any. */
  layerId?: string;
}

/** A named group of parts, such as "Frame" or "Decking", that can be selected, hidden and folded as one. */
export interface Layer {
  id: string;
  name: string;
  /** Not drawn in the 3D view. Its parts still count in the cut list, plan and shopping list. */
  hidden?: boolean;
  /** Folded in the parts list. */
  collapsed?: boolean;
}

/** How a material is treated. It sets the colour it is drawn in and what a store is searched for. */
export type Finish = "untreated" | "treated" | "brown" | "painted";

export interface Stock {
  id: string;
  kind: "lumber" | "sheet";
  name: string;
  thickness: number;
  /** Lumber: board width. Sheet: sheet width. */
  width: number;
  /** Lumber: lengths you can buy. Sheet: a single sheet length. */
  lengths: number[];
  color: string;
  /** Untreated when missing. */
  finish?: Finish;
  /** What to type into a store's search box for this material. Defaults to a guess from the size. */
  search?: string;
}

/** Something to buy that is not cut from stock: screws, glue, hinges. */
export interface Supply {
  id: string;
  name: string;
  qty: number;
}

/** The product a shopping line maps to at one store. */
export interface ProductLink {
  /** Product page on the store's own site, or empty. */
  url: string;
  /** Lumber: per metre. Sheets: per sheet. Supplies: each. Hardware: per pack. */
  price: number | null;
  /** Hardware only: how many pieces come in the pack the price is for. */
  pack?: number;
}

/** How two touching parts are held together. */
export type FastenerId = "screws" | "nails" | "angled" | "bracket" | "hanger" | "dowels" | "glue" | "none";

/** The user's choice for one joint; anything left out falls back to Woody's suggestion. */
export interface JointChoice {
  fastener: FastenerId;
  /** How many screws, brackets, hangers or dowels; unset means the suggested number. */
  qty?: number;
  /**
   * The slots of the joint (see `Joint.spots`) the user put a screw in, and the ones with a
   * nail. A joint can hold both. When either is set, they are also how many there are, and
   * `fastener` is "screws" if there is a screw, else "nails".
   */
  screws?: number[];
  nails?: number[];
}

/** A to-do the user added to the assembly plan, e.g. "Sand and oil". */
export interface PlanNote {
  id: string;
  text: string;
  done: boolean;
}

export interface Project {
  id: string;
  name: string;
  parts: Part[];
  /** Groups of parts, in the order they are listed. A part names its layer in `layerId`. */
  layers: Layer[];
  stock: Stock[];
  /** Saw blade width, lost on every cut. */
  kerf: number;
  /** Drag snapping grid. */
  grid: number;
  supplies: Supply[];
  /** The store the shopping list is shown for. */
  storeId: string;
  /** Shopping line key (`stock:<id>`, `supply:<id>` or `hw:<key>`) → store id → product. */
  products: Record<string, Record<string, ProductLink>>;
  /** Joint key (the two part ids, sorted, joined with `|`) → chosen fastener. */
  joints: Record<string, JointChoice>;
  /** Assembly plan step keys that are ticked off. */
  planDone: Record<string, true>;
  planNotes: PlanNote[];
  updatedAt: number;
}
