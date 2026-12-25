/** Stock layout: fitting parts onto the boards and sheets you buy. */

export interface LinearPiece {
  id: string;
  length: number;
}

export interface LinearBoard {
  stockLength: number;
  cuts: { id: string; length: number; offset: number }[];
  /** Usable length left over after the last cut. */
  offcut: number;
}

export interface LinearResult {
  boards: LinearBoard[];
  /** Pieces longer than the longest board you can buy. */
  tooLong: string[];
}

/**
 * First-fit-decreasing along the longest available board, then each board is
 * swapped for the shortest length that still holds its pieces. A blade kerf is
 * lost between neighbouring pieces.
 */
export function packLinear(pieces: LinearPiece[], stockLengths: number[], kerf: number): LinearResult {
  const lengths = [...stockLengths].filter((l) => l > 0).sort((a, b) => a - b);
  const longest = lengths[lengths.length - 1] ?? 0;
  const tooLong: string[] = [];
  const bins: { used: number; cuts: LinearBoard["cuts"] }[] = [];

  for (const piece of [...pieces].sort((a, b) => b.length - a.length)) {
    if (piece.length > longest) {
      tooLong.push(piece.id);
      continue;
    }
    let bin = bins.find((b) => b.used + piece.length <= longest + 1e-6);
    if (!bin) {
      bin = { used: 0, cuts: [] };
      bins.push(bin);
    }
    bin.cuts.push({ id: piece.id, length: piece.length, offset: bin.used });
    bin.used += piece.length + kerf;
  }

  const boards = bins.map((bin) => {
    const needed = bin.used - kerf;
    const stockLength = lengths.find((l) => l >= needed - 1e-6) ?? longest;
    return { stockLength, cuts: bin.cuts, offcut: Math.max(0, stockLength - bin.used) };
  });
  return { boards, tooLong };
}

export interface PanelPiece {
  id: string;
  /** Along the sheet's length (the grain). */
  length: number;
  width: number;
  canRotate: boolean;
}

export interface Placement {
  id: string;
  x: number;
  y: number;
  /** Size as placed: w along the sheet's length, h across it. */
  w: number;
  h: number;
  rotated: boolean;
}

export interface SheetResult {
  sheets: { placements: Placement[]; usedArea: number }[];
  tooBig: string[];
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Guillotine packing, so every layout can be cut with straight edge-to-edge
 * cuts on a table saw or with a track saw. Largest panels first, each into the
 * free rectangle it fits most snugly.
 */
export function packSheets(pieces: PanelPiece[], sheetLength: number, sheetWidth: number, kerf: number): SheetResult {
  const tooBig: string[] = [];
  const bins: { free: Rect[]; placements: Placement[] }[] = [];
  const order = [...pieces].sort(
    (a, b) => Math.max(b.length, b.width) - Math.max(a.length, a.width) || b.length * b.width - a.length * a.width,
  );

  for (const piece of order) {
    const orientations: { w: number; h: number; rotated: boolean }[] = [
      { w: piece.length, h: piece.width, rotated: false },
    ];
    if (piece.canRotate && piece.length !== piece.width) {
      orientations.push({ w: piece.width, h: piece.length, rotated: true });
    }
    const fitsSheet = orientations.some((o) => o.w <= sheetLength && o.h <= sheetWidth);
    if (!fitsSheet) {
      tooBig.push(piece.id);
      continue;
    }

    let placed = false;
    for (const bin of bins) {
      if (place(bin, piece.id, orientations, kerf)) {
        placed = true;
        break;
      }
    }
    if (!placed) {
      const bin = { free: [{ x: 0, y: 0, w: sheetLength, h: sheetWidth }], placements: [] };
      bins.push(bin);
      place(bin, piece.id, orientations, kerf);
    }
  }

  return {
    sheets: bins.map((b) => ({
      placements: b.placements,
      usedArea: b.placements.reduce((sum, p) => sum + p.w * p.h, 0),
    })),
    tooBig,
  };
}

function place(
  bin: { free: Rect[]; placements: Placement[] },
  id: string,
  orientations: { w: number; h: number; rotated: boolean }[],
  kerf: number,
): boolean {
  let best: { index: number; o: (typeof orientations)[number]; score: number } | null = null;
  bin.free.forEach((rect, index) => {
    for (const o of orientations) {
      if (o.w > rect.w + 1e-6 || o.h > rect.h + 1e-6) continue;
      const score = Math.min(rect.w - o.w, rect.h - o.h);
      if (!best || score < best.score) best = { index, o, score };
    }
  });
  const pick = best as { index: number; o: (typeof orientations)[number]; score: number } | null;
  if (!pick) return false;

  const rect = bin.free[pick.index];
  const { w, h, rotated } = pick.o;
  bin.placements.push({ id, x: rect.x, y: rect.y, w, h, rotated });
  bin.free.splice(pick.index, 1);

  const rightW = rect.w - w - kerf;
  const belowH = rect.h - h - kerf;
  // Cut along the shorter leftover first, which keeps the bigger offcut whole.
  const fullWidthBelow = rect.w - w < rect.h - h;
  if (rightW > 0) {
    bin.free.push({ x: rect.x + w + kerf, y: rect.y, w: rightW, h: fullWidthBelow ? h : rect.h });
  }
  if (belowH > 0) {
    bin.free.push({ x: rect.x, y: rect.y + h + kerf, w: fullWidthBelow ? rect.w : w, h: belowH });
  }
  return true;
}
