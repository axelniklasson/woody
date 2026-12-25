import type { EndCut, Part, Project, Stock } from "../types";
import { t } from "../i18n";
import { packLinear, packSheets, type LinearResult, type SheetResult } from "./pack";

export interface CutGroup {
  /** Letter used in the table and on the layout diagrams. */
  label: string;
  length: number;
  width: number;
  thickness: number;
  startCut: EndCut;
  endCut: EndCut;
  grainLock: boolean;
  parts: Part[];
}

export interface StockSection {
  stock: Stock;
  groups: CutGroup[];
  linear: LinearResult | null;
  sheets: SheetResult | null;
  /** What to buy: quantity and stock length. */
  buy: { qty: number; length: number }[];
  /** Share of the bought material that ends up in parts, 0–1. */
  yield: number;
  problems: string[];
}

export interface CutList {
  sections: StockSection[];
  /** Part id → group label. */
  labels: Map<string, string>;
  totalParts: number;
  doneParts: number;
}

function letters(index: number): string {
  let s = "";
  for (let n = index; n >= 0; n = Math.floor(n / 26) - 1) s = String.fromCharCode(65 + (n % 26)) + s;
  return s;
}

function groupKey(p: Part, sheet: boolean): string {
  const cuts = [p.startCut.miter, p.startCut.bevel, p.endCut.miter, p.endCut.bevel].join(",");
  return [p.length, sheet ? p.width : "", cuts, sheet ? p.grainLock : ""].join("|");
}

export function describeCut(cut: EndCut): string {
  const bits: string[] = [];
  if (cut.miter) bits.push(t("{angle}° miter", { angle: Math.abs(cut.miter) }));
  if (cut.bevel) bits.push(t("{angle}° bevel", { angle: Math.abs(cut.bevel) }));
  return bits.length ? bits.join(" + ") : t("Square");
}

export function buildCutList(project: Project): CutList {
  const labels = new Map<string, string>();
  const sections: StockSection[] = [];
  let next = 0;

  for (const stock of project.stock) {
    const parts = project.parts.filter((p) => p.stockId === stock.id);
    if (parts.length === 0) continue;
    const sheet = stock.kind === "sheet";

    const byKey = new Map<string, Part[]>();
    for (const p of parts) {
      const key = groupKey(p, sheet);
      byKey.set(key, [...(byKey.get(key) ?? []), p]);
    }
    const groups: CutGroup[] = [...byKey.values()]
      .sort((a, b) => b[0].length - a[0].length || b[0].width - a[0].width)
      .map((members) => {
        const first = members[0];
        const label = letters(next++);
        for (const m of members) labels.set(m.id, label);
        return {
          label,
          length: first.length,
          width: first.width,
          thickness: first.thickness,
          startCut: first.startCut,
          endCut: first.endCut,
          grainLock: first.grainLock,
          parts: members,
        };
      });

    const problems: string[] = [];
    let linear: LinearResult | null = null;
    let sheets: SheetResult | null = null;
    let buy: StockSection["buy"] = [];
    let bought = 0;
    let used = 0;

    if (sheet) {
      const sheetLength = stock.lengths[0] ?? 0;
      sheets = packSheets(
        parts.map((p) => ({ id: p.id, length: p.length, width: p.width, canRotate: !p.grainLock })),
        sheetLength,
        stock.width,
        project.kerf,
      );
      if (sheets.sheets.length) buy = [{ qty: sheets.sheets.length, length: sheetLength }];
      bought = sheets.sheets.length * sheetLength * stock.width;
      used = sheets.sheets.reduce((sum, s) => sum + s.usedArea, 0);
      for (const id of sheets.tooBig) {
        const p = parts.find((x) => x.id === id)!;
        problems.push(t("{name} ({length} × {width}) is larger than a sheet.", { name: p.name, length: p.length, width: p.width }));
      }
    } else {
      linear = packLinear(
        parts.map((p) => ({ id: p.id, length: p.length })),
        stock.lengths,
        project.kerf,
      );
      const counts = new Map<number, number>();
      for (const b of linear.boards) counts.set(b.stockLength, (counts.get(b.stockLength) ?? 0) + 1);
      buy = [...counts.entries()].sort((a, b) => b[0] - a[0]).map(([length, qty]) => ({ qty, length }));
      bought = linear.boards.reduce((sum, b) => sum + b.stockLength, 0);
      used = linear.boards.reduce((sum, b) => sum + b.cuts.reduce((s, c) => s + c.length, 0), 0);
      for (const id of linear.tooLong) {
        const p = parts.find((x) => x.id === id)!;
        problems.push(t("{name} ({length}) is longer than the longest board.", { name: p.name, length: p.length }));
      }
    }

    sections.push({ stock, groups, linear, sheets, buy, yield: bought > 0 ? used / bought : 0, problems });
  }

  return {
    sections,
    labels,
    totalParts: project.parts.length,
    doneParts: project.parts.filter((p) => p.done).length,
  };
}
