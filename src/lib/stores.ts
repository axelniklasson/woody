import type { Stock } from "../types";

/**
 * A shop the shopping list can point at. None of these retailers offers a
 * public product or price feed that a browser may call, so a store here is a
 * search deep link plus whatever product page and price the user pins to a
 * line. Adding a store is one more entry in `STORES`.
 */
export interface StoreProvider {
  id: string;
  name: string;
  /** Registrable domain; product links must live on it. */
  host: string;
  currency: string;
  searchUrl(query: string): string;
}

const plus = (query: string) => encodeURIComponent(query.trim()).replace(/%20/g, "+");

export const STORES: StoreProvider[] = [
  {
    id: "bauhaus",
    name: "Bauhaus",
    host: "bauhaus.se",
    currency: "kr",
    searchUrl: (q) => `https://www.bauhaus.se/catalogsearch/result/?q=${plus(q)}`,
  },
  {
    id: "byggmax",
    name: "Byggmax",
    host: "byggmax.se",
    currency: "kr",
    searchUrl: (q) => `https://www.byggmax.se/catalogsearch/result/?q=${plus(q)}`,
  },
  {
    id: "hornbach",
    name: "Hornbach",
    host: "hornbach.se",
    currency: "kr",
    searchUrl: (q) => `https://www.hornbach.se/s/${encodeURIComponent(q.trim())}/`,
  },
  {
    id: "jula",
    name: "Jula",
    host: "jula.se",
    currency: "kr",
    searchUrl: (q) => `https://www.jula.se/search/?query=${encodeURIComponent(q.trim())}`,
  },
];

export const DEFAULT_STORE = STORES[0].id;

export function storeById(id: string): StoreProvider {
  return STORES.find((s) => s.id === id) ?? STORES[0];
}

/**
 * Accepts a pasted product link only if it is an https page on the store's own
 * domain. Projects travel in share links, so a link labelled with a store's
 * name must never lead anywhere else.
 */
export function cleanProductUrl(store: StoreProvider, raw: string): string | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (host !== store.host && !host.endsWith(`.${store.host}`)) return null;
    url.protocol = "https:";
    url.username = "";
    url.password = "";
    return url.toString();
  } catch {
    return null;
  }
}

/** A starting search phrase for a material, in the language the stores use. */
export function defaultSearch(stock: Stock): string {
  // Treated wood is sold as its own product, so the treatment leads the search.
  const treated = TREATMENT[stock.finish ?? ""] ?? "";
  if (stock.kind === "sheet") {
    const name = stock.name.replace(/\s*\d+([.,]\d+)?\s*(mm)?$/i, "").trim() || "skiva";
    return `${treated}${name} ${stock.thickness} mm`;
  }
  const size = `${stock.thickness}x${stock.width}`;
  return `${treated}${stock.thickness >= 34 ? "regel" : "virke"} ${size}`;
}

const TREATMENT: Record<string, string> = { treated: "tryckimpregnerad ", brown: "brun tryckimpregnerad " };

export function searchFor(stock: Stock): string {
  return stock.search?.trim() || defaultSearch(stock);
}
