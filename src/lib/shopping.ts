import type { ProductLink, Project } from "../types";
import { t } from "../i18n";
import type { CutList } from "./cutlist";
import type { HardwareNeed } from "./plan";
import { finishNote } from "./stock";
import { searchFor, type StoreProvider } from "./stores";

export interface ShoppingLine {
  /** `stock:<id>`, `supply:<id>` or `hw:<key>`; the key products are pinned under. */
  key: string;
  kind: "lumber" | "sheet" | "hardware" | "supply";
  title: string;
  /** What to put in the trolley, e.g. "2 × 4800, 1 × 2400". */
  detail: string;
  /** What the price multiplies: metres of lumber, sheets, or pieces. */
  amount: number;
  unit: "m" | "sheet" | "pc";
  search: string;
  color?: string;
}

/** Materials from the cut list, then the hardware the assembly plan calls for, then the user's own supplies. */
export function shoppingLines(project: Project, cutList: CutList, hardware: HardwareNeed[] = []): ShoppingLine[] {
  const lines: ShoppingLine[] = [];
  for (const section of cutList.sections) {
    const { stock, buy } = section;
    if (buy.length === 0) continue;
    if (stock.kind === "sheet") {
      const sheets = buy.reduce((sum, b) => sum + b.qty, 0);
      lines.push({
        key: `stock:${stock.id}`,
        kind: "sheet",
        title: stock.name + finishNote(stock),
        detail: t("{qty} × {width} × {length} mm, {thickness} mm thick", { qty: sheets, width: stock.width, length: stock.lengths[0] ?? 0, thickness: stock.thickness }),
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
        title: stock.name + finishNote(stock),
        detail: buy.map((b) => `${b.qty} × ${b.length} mm`).join(", "),
        amount: Math.round(metres * 100) / 100,
        unit: "m",
        search: searchFor(stock),
        color: stock.color,
      });
    }
  }
  for (const need of hardware) {
    lines.push({
      key: `hw:${need.key}`,
      kind: "hardware",
      title: need.name,
      detail: `${need.qty} ${t("pc")}`,
      amount: need.qty,
      unit: "pc",
      search: need.search,
    });
  }
  for (const supply of project.supplies) {
    lines.push({
      key: `supply:${supply.id}`,
      kind: "supply",
      title: supply.name || t("Unnamed supply"),
      detail: `${supply.qty} ${t("pc")}`,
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

/** Hardware comes in packs: how many to buy to cover the line. Everything else is bought by its own unit. */
export function packsFor(line: ShoppingLine, product: ProductLink | null): number {
  if (line.kind !== "hardware") return line.amount;
  return Math.ceil(line.amount / Math.max(1, product?.pack ?? 1));
}

export function lineTotal(line: ShoppingLine, product: ProductLink | null): number | null {
  if (!product || product.price === null) return null;
  return Math.round(product.price * packsFor(line, product) * 100) / 100;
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
    const packs = product?.pack && product.pack > 1 ? `, ${t("{packs} × pack of {pack}", { packs: packsFor(line, product), pack: product.pack })}` : "";
    return `- ${line.title}: ${line.detail}${packs}${total === null ? "" : ` (${money(total, store.currency)})`}\n  ${link}`;
  });
  const sum = storeTotal(project, lines, store.id);
  const words = { store: store.name, total: money(sum.total, store.currency), missing: sum.missing };
  const footer = !sum.priced ? "" : `\n${sum.missing ? t("Total at {store}: {total} ({missing} not priced)", words) : t("Total at {store}: {total}", words)}`;
  return `${t("{name}, shopping list for {store}", { name: project.name, store: store.name })}\n\n${rows.join("\n")}${footer}\n`;
}
