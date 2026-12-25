import type { Part, Stock } from "../types";
import { makePart } from "./stock";

export interface TableOptions {
  length: number;
  width: number;
  height: number;
  /** How far the top sticks out past the legs. */
  overhang: number;
  stretchers: boolean;
  legStock: Stock;
  railStock: Stock;
  topStock: Stock;
}

/** Four legs, aprons flush with the outside of the legs, an optional lower frame, and a top. */
export function buildTable(o: TableOptions): Part[] {
  const top = o.topStock.thickness;
  const legLength = o.height - top;
  const legT = o.legStock.thickness; // along the table's length
  const legW = o.legStock.width; // along the table's width
  const railT = o.railStock.thickness;
  const railW = o.railStock.width;
  const parts: Part[] = [];

  const legX = o.length / 2 - o.overhang - legT / 2;
  const legZ = o.width / 2 - o.overhang - legW / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      parts.push(
        makePart(o.legStock, {
          name: "Leg",
          length: legLength,
          position: [sx * legX, legLength / 2, sz * legZ],
          rotation: [0, 0, 90],
        }),
      );
    }
  }

  const longRail = o.length - 2 * o.overhang - 2 * legT;
  const shortRail = o.width - 2 * o.overhang - 2 * legW;
  const frame = (name: string, y: number) => {
    for (const s of [-1, 1]) {
      parts.push(
        makePart(o.railStock, {
          name: `${name}, long`,
          length: longRail,
          position: [0, y, s * (o.width / 2 - o.overhang - railT / 2)],
          rotation: [90, 0, 0],
        }),
        makePart(o.railStock, {
          name: `${name}, short`,
          length: shortRail,
          position: [s * (o.length / 2 - o.overhang - railT / 2), y, 0],
          rotation: [90, 0, 90],
        }),
      );
    }
  };
  frame("Apron", legLength - railW / 2);
  if (o.stretchers) frame("Stretcher", Math.min(150, legLength / 3) + railW / 2);

  parts.push(
    makePart(o.topStock, {
      name: "Top",
      length: o.length,
      width: o.width,
      position: [0, o.height - top / 2, 0],
    }),
  );
  return parts;
}

export interface BoxOptions {
  length: number;
  width: number;
  /** Ignored for lumber sides, where the board width sets the height. */
  height: number;
  corners: "butt" | "miter";
  sideStock: Stock;
  /** Leave out for an open frame. */
  bottomStock: Stock | null;
}

/** Four sides standing on edge, joined with butt or 45° mitred corners, and a bottom that sits inside. */
export function buildBox(o: BoxOptions): Part[] {
  const t = o.sideStock.thickness;
  const h = o.sideStock.kind === "lumber" ? o.sideStock.width : o.height;
  const miter = o.corners === "miter";
  const parts: Part[] = [];

  // Rotated [90,0,0] a board's top face points to +Z; rotated [90,0,90] it points to −X.
  // The bevel's long point goes on whichever face is the outside of the box.
  const side = (name: string, length: number, position: Part["position"], rotation: Part["rotation"], outerIsTop: boolean) => {
    const bevel = miter ? (outerIsTop ? 45 : -45) : 0;
    parts.push(
      makePart(o.sideStock, {
        name,
        length,
        width: h,
        position,
        rotation,
        startCut: { miter: 0, bevel },
        endCut: { miter: 0, bevel },
      }),
    );
  };

  const endLength = miter ? o.width : o.width - 2 * t;
  side("Front", o.length, [0, h / 2, o.width / 2 - t / 2], [90, 0, 0], true);
  side("Back", o.length, [0, h / 2, -(o.width / 2 - t / 2)], [90, 0, 0], false);
  side("Left end", endLength, [-(o.length / 2 - t / 2), h / 2, 0], [90, 0, 90], true);
  side("Right end", endLength, [o.length / 2 - t / 2, h / 2, 0], [90, 0, 90], false);

  if (o.bottomStock) {
    const bt = o.bottomStock.thickness;
    const inner = makePart(o.bottomStock, {
      name: "Bottom",
      length: o.length - 2 * t,
      position: [0, bt / 2, 0],
    });
    if (o.bottomStock.kind === "sheet") inner.width = o.width - 2 * t;
    parts.push(inner);
  }
  return parts;
}
