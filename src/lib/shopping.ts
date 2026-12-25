import type { ProductLink, Project } from "../types";
import type { CutList } from "./cutlist";
import { searchFor, type StoreProvider } from "./stores";

export interface ShoppingLine {
  /** `stock:<id>` or `supply:<id>`; the key products are pinned under. */
  key: string;
  kind: "lumber" | "sheet" | "supply";
  title: string;
  /** What to put in the trolley, e.g. "2 × 4800, 1 × 2400". */
  detail: string;
  /** What the price multiplies: metres of lumber, sheets, or pieces. */
  amount: number;
  unit: "m" | "sheet" | "pc";
  search: string;
  color?: string;
}

export function shoppingLines(project: Project, cutList: CutList): ShoppingLine[] {
  const lines: ShoppingLine[] = [];
  for (const section of cutList.sections) {
    const { stock, buy } = section;
    if (buy.length === 0) continue;
    if (stock.kind === "sheet") {
      const sheets = buy.reduce((sum, b) => sum + b.qty, 0);
      lines.push({
        key: `stock:${stock.id}`,
        kind: "sheet",
        title: stock.name,
        detail: `${sheets} × ${stock.width} × ${stock.lengths[0] ?? 0} mm, ${stock.thickness} mm thick`,
        amount: sheets,
        unit: "sheet",
        search: searchFor(stock),
        color: stock.color,
      });
    } else {
      const metres = buy.reduce((sum, b) => sum + b.qty * b.length, 0) / 1000;
      lines.push({
        key: `stock:${stock.id}`,
        kind: "lumber",
        title: stock.name,
        detail: buy.map((b) => `${b.qty} × ${b.length} mm`).join(", "),
        amount: Math.round(metres * 100) / 100,
        unit: "m",
        search: searchFor(stock),
        color: stock.color,
      });
    }
  }
  for (const supply of project.supplies) {
    lines.push({
      key: `supply:${supply.id}`,
      kind: "supply",
      title: supply.name || "Unnamed supply",
      detail: `${supply.qty} pc`,
      amount: supply.qty,
      unit: "pc",
      search: supply.name,
    });
  }
  return lines;
}

export function productFor(project: Project, key: string, storeId: string): ProductLink | null {
  return project.products[key]?.[storeId] ?? null;
}

export function lineTotal(line: ShoppingLine, product: ProductLink | null): number | null {
  if (!product || product.price === null) return null;
  return Math.round(product.price * line.amount * 100) / 100;
}

export interface StoreTotal {
  total: number;
  priced: number;
  missing: number;
}

export function storeTotal(project: Project, lines: ShoppingLine[], storeId: string): StoreTotal {
  const result: StoreTotal = { total: 0, priced: 0, missing: 0 };
  for (const line of lines) {
    const value = lineTotal(line, productFor(project, line.key, storeId));
    if (value === null) result.missing++;
    else {
      result.total += value;
      result.priced++;
    }
  }
  result.total = Math.round(result.total * 100) / 100;
  return result;
}

export function money(value: number, currency: string): string {
  const rounded = Math.round(value * 100) / 100;
  const text = Number.isInteger(rounded) ? String(rounded) : rounded.toFixed(2);
  return `${text.replace(/\B(?=(\d{3})+(?!\d))/g, " ")} ${currency}`;
}

/** The list as plain text, for a notes app or a message. */
export function shoppingText(project: Project, lines: ShoppingLine[], store: StoreProvider): string {
  const rows = lines.map((line) => {
    const product = productFor(project, line.key, store.id);
    const total = lineTotal(line, product);
    const link = product?.url || store.searchUrl(line.search);
    return `- ${line.title}: ${line.detail}${total === null ? "" : ` (${money(total, store.currency)})`}\n  ${link}`;
  });
  const sum = storeTotal(project, lines, store.id);
  const footer = sum.priced ? `\nTotal at ${store.name}: ${money(sum.total, store.currency)}${sum.missing ? ` (${sum.missing} not priced)` : ""}` : "";
  return `${project.name}, shopping list for ${store.name}\n\n${rows.join("\n")}${footer}\n`;
}
