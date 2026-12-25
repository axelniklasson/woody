import { useMemo, useState } from "react";
import type { Project } from "../types";
import { copyText } from "../lib/actions";
import { buildCutList } from "../lib/cutlist";
import { lineTotal, money, productFor, shoppingLines, shoppingText, storeTotal, type ShoppingLine } from "../lib/shopping";
import { cleanProductUrl, defaultSearch, storeById, STORES, type StoreProvider } from "../lib/stores";
import { useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

const UNIT_LABEL = { m: "per m", sheet: "per sheet", pc: "each" } as const;

export function ShoppingView() {
  const project = useProject();
  const setStore = useStore((s) => s.setStore);
  const addSupply = useStore((s) => s.addSupply);
  const notify = useStore((s) => s.notify);
  const cutList = useMemo(() => buildCutList(project), [project]);
  const lines = useMemo(() => shoppingLines(project, cutList), [project, cutList]);
  const store = storeById(project.storeId);
  const materials = lines.filter((l) => l.kind !== "supply");
  const supplies = lines.filter((l) => l.kind === "supply");
  const total = storeTotal(project, lines, store.id);

  const copy = async () => {
    notify((await copyText(shoppingText(project, lines, store))) ? "Shopping list copied" : "Could not copy the list");
  };

  return (
    <div className="cutlist shopping" data-tour="page">
      <header className="cutlist-head">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">Shopping list · {lines.length} {lines.length === 1 ? "line" : "lines"}</p>
        </div>
        <div className="head-actions no-print">
          <button className="btn" onClick={() => void copy()} disabled={lines.length === 0}>
            <Icon name="copy" />
            Copy list
          </button>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="print" />
            Print
          </button>
        </div>
      </header>

      <section className="card">
        <h2>Store</h2>
        <div className="store-picker" role="radiogroup" aria-label="Store">
          {STORES.map((s) => {
            const sum = storeTotal(project, lines, s.id);
            return (
              <button key={s.id} role="radio" aria-checked={s.id === store.id} className={`store ${s.id === store.id ? "on" : ""}`} onClick={() => setStore(s.id)}>
                <strong>{s.name}</strong>
                <span className="muted">
                  {sum.priced === 0 ? "No prices yet" : `${money(sum.total, s.currency)}${sum.missing ? ` · ${sum.missing} missing` : ""}`}
                </span>
              </button>
            );
          })}
        </div>
        <p className="note no-print">
          These stores have no price feed an app can read, so Woody opens their search for each line. Paste the product link and price you pick
          and they are saved per store, so you can compare.
        </p>
      </section>

      <section className="card">
        <h2>Materials</h2>
        {materials.length === 0 ? (
          <p className="empty">Nothing to buy yet. Add parts in the design view and the boards and sheets to buy show up here.</p>
        ) : (
          materials.map((line) => <Line key={`${line.key}:${store.id}`} line={line} project={project} store={store} />)
        )}
      </section>

      <section className="card">
        <h2>Supplies</h2>
        {supplies.length === 0 && <p className="empty">Screws, glue, hinges, finish: anything that is not cut from stock.</p>}
        {supplies.map((line) => (
          <Line key={`${line.key}:${store.id}`} line={line} project={project} store={store} />
        ))}
        <button className="btn no-print" onClick={addSupply}>
          <Icon name="plus" />
          Add supply
        </button>
      </section>

      <section className="card total-card">
        <div>
          <h2>Total at {store.name}</h2>
          <p className="muted">
            {total.priced === 0
              ? "Add prices to see what the trip costs."
              : total.missing
                ? `${total.missing} ${total.missing === 1 ? "line has" : "lines have"} no price yet.`
                : "Every line is priced."}
          </p>
        </div>
        <strong className="total">{total.priced ? money(total.total, store.currency) : "–"}</strong>
      </section>
    </div>
  );
}

function Line({ line, project, store }: { line: ShoppingLine; project: Project; store: StoreProvider }) {
  const setProduct = useStore((s) => s.setProduct);
  const updateStock = useStore((s) => s.updateStock);
  const updateSupply = useStore((s) => s.updateSupply);
  const removeSupply = useStore((s) => s.removeSupply);
  const product = productFor(project, line.key, store.id);
  const total = lineTotal(line, product);
  const id = line.key.slice(line.key.indexOf(":") + 1);
  const supply = line.kind === "supply" ? project.supplies.find((s) => s.id === id) : undefined;
  const stock = line.kind === "supply" ? undefined : project.stock.find((s) => s.id === id);

  const [link, setLink] = useState<string | null>(null);
  const [linkError, setLinkError] = useState(false);
  const [price, setPrice] = useState<string | null>(null);

  const commitLink = (text: string) => {
    if (text.trim() === "") {
      setLinkError(false);
      setLink(null);
      if (product?.url) setProduct(line.key, store.id, { url: "" });
      return;
    }
    const clean = cleanProductUrl(store, text);
    setLinkError(!clean);
    if (clean) {
      setLink(null);
      setProduct(line.key, store.id, { url: clean });
    }
  };

  const commitPrice = (text: string) => {
    const trimmed = text.replace(",", ".").trim();
    if (trimmed === "") {
      if (product && product.price !== null) setProduct(line.key, store.id, { price: null });
      return;
    }
    const n = Number(trimmed);
    if (Number.isFinite(n) && n >= 0 && n !== product?.price) setProduct(line.key, store.id, { price: n });
  };

  const amount = line.unit === "m" ? `${fmt(line.amount)} m` : line.unit === "sheet" ? `${line.amount} ${line.amount === 1 ? "sheet" : "sheets"}` : `${fmt(line.amount)} pc`;

  return (
    <div className="shop-line">
      <div className="shop-what">
        {supply ? (
          <div className="supply-edit">
            <label className="field grow">
              <span className="field-label">Supply</span>
              <span className="field-input">
                <input type="text" value={supply.name} maxLength={80} placeholder="Wood screws 5 × 80" onChange={(e) => updateSupply(supply.id, { name: e.target.value })} />
              </span>
            </label>
            <label className="field qty">
              <span className="field-label">Qty</span>
              <span className="field-input">
                <input
                  type="text"
                  inputMode="decimal"
                  value={fmt(supply.qty)}
                  onChange={(e) => {
                    const n = Number(e.target.value.replace(",", "."));
                    if (Number.isFinite(n) && n >= 0) updateSupply(supply.id, { qty: n });
                  }}
                />
              </span>
            </label>
            <button className="icon-btn no-print" onClick={() => removeSupply(supply.id)} aria-label={`Remove ${line.title}`} title="Remove supply">
              <Icon name="trash" />
            </button>
          </div>
        ) : (
          <>
            <div className="shop-title">
              <span className="swatch" style={{ background: line.color }} />
              <strong>{line.title}</strong>
              <span className="muted"> · {amount}</span>
            </div>
            <div className="shop-detail">{line.detail}</div>
          </>
        )}
      </div>

      <div className="shop-links no-print">
        {line.search.trim() ? (
          <a className="btn" href={store.searchUrl(line.search)} target="_blank" rel="noopener noreferrer">
            Search {store.name}
            <Icon name="external" />
          </a>
        ) : (
          <button className="btn" disabled>
            Search {store.name}
          </button>
        )}
        {product?.url && (
          <a className="btn" href={product.url} target="_blank" rel="noopener noreferrer">
            Open product
            <Icon name="external" />
          </a>
        )}
      </div>

      <div className="shop-fields">
        {stock && (
          <label className="field no-print" title="The words sent to the store's search">
            <span className="field-label">Search words</span>
            <span className="field-input">
              <input
                type="text"
                value={stock.search ?? ""}
                maxLength={80}
                placeholder={defaultSearch(stock)}
                onChange={(e) => updateStock(stock.id, { search: e.target.value })}
              />
            </span>
          </label>
        )}
        <label className="field grow no-print">
          <span className="field-label">Product link at {store.name}</span>
          <span className={`field-input ${linkError ? "invalid" : ""}`}>
            <input
              type="url"
              inputMode="url"
              value={link ?? product?.url ?? ""}
              placeholder={`Paste from ${store.host}`}
              onChange={(e) => {
                setLink(e.target.value);
                setLinkError(false);
              }}
              onBlur={(e) => commitLink(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </span>
          {linkError && <span className="field-error">That is not a {store.host} link.</span>}
        </label>
        <label className="field price">
          <span className="field-label">Price {UNIT_LABEL[line.unit]}</span>
          <span className="field-input">
            <input
              type="text"
              inputMode="decimal"
              value={price ?? (product?.price === null || product?.price === undefined ? "" : String(product.price))}
              placeholder="0"
              onChange={(e) => {
                setPrice(e.target.value);
                commitPrice(e.target.value);
              }}
              onBlur={() => setPrice(null)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
            <span className="field-unit">{store.currency}</span>
          </span>
        </label>
        <div className="shop-total">
          <span className="field-label">Total</span>
          <strong>{total === null ? "–" : money(total, store.currency)}</strong>
        </div>
      </div>
    </div>
  );
}
