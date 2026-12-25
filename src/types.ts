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
}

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
  /** Lumber: per metre. Sheets: per sheet. Supplies: each. */
  price: number | null;
}

export interface Project {
  id: string;
  name: string;
  parts: Part[];
  stock: Stock[];
  /** Saw blade width, lost on every cut. */
  kerf: number;
  /** Drag snapping grid. */
  grid: number;
  supplies: Supply[];
  /** The store the shopping list is shown for. */
  storeId: string;
  /** Shopping line key (`stock:<id>` or `supply:<id>`) → store id → product. */
  products: Record<string, Record<string, ProductLink>>;
  updatedAt: number;
}
