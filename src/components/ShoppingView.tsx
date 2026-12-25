import { useMemo, useState } from "react";
import type { Project } from "../types";
import { copyText } from "../lib/actions";
import { buildCutList } from "../lib/cutlist";
import { buildPlan } from "../lib/plan";
import { lineTotal, money, packsFor, productFor, shoppingLines, shoppingText, storeTotal, type ShoppingLine } from "../lib/shopping";
import { cleanProductUrl, defaultSearch, storeById, STORES, type StoreProvider } from "../lib/stores";
import { t, tk } from "../i18n";
import { useLang, useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

const PRICE_LABEL = { m: tk("Price per m"), sheet: tk("Price per sheet"), pc: tk("Price each") } as const;

export function ShoppingView() {
  const project = useProject();
  const setStore = useStore((s) => s.setStore);
  const setView = useStore((s) => s.setView);
  const addSupply = useStore((s) => s.addSupply);
  const notify = useStore((s) => s.notify);
  const lang = useLang();
  const cutList = useMemo(() => buildCutList(project), [project, lang]);
  const plan = useMemo(() => buildPlan(project, cutList.labels), [project, cutList]);
  const lines = useMemo(() => shoppingLines(project, cutList, plan.hardware), [project, cutList, plan]);
  const store = storeById(project.storeId);
  const materials = lines.filter((l) => l.kind === "lumber" || l.kind === "sheet");
  const hardware = lines.filter((l) => l.kind === "hardware");
  const supplies = lines.filter((l) => l.kind === "supply");
  const total = storeTotal(project, lines, store.id);

  const copy = async () => {
    notify((await copyText(shoppingText(project, lines, store))) ? t("Shopping list copied") : t("Could not copy the list"));
  };

  return (
    <div className="cutlist shopping" data-tour="page">
      <header className="cutlist-head">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">{lines.length === 1 ? t("Shopping list · 1 line") : t("Shopping list · {n} lines", { n: lines.length })}</p>
        </div>
        <div className="head-actions no-print">
          <button className="btn" onClick={() => void copy()} disabled={lines.length === 0}>
            <Icon name="copy" />
            {t("Copy list")}
          </button>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="print" />
            {t("Print")}
          </button>
        </div>
      </header>

      <section className="card">
        <h2>{t("Store")}</h2>
        <div className="store-picker" role="radiogroup" aria-label={t("Store")}>
          {STORES.map((s) => {
            const sum = storeTotal(project, lines, s.id);
            return (
              <button key={s.id} role="radio" aria-checked={s.id === store.id} className={`store ${s.id === store.id ? "on" : ""}`} onClick={() => setStore(s.id)}>
                <strong>{s.name}</strong>
                <span className="muted">
                  {sum.priced === 0
                    ? t("No prices yet")
                    : sum.missing
                      ? t("{total} · {n} missing", { total: money(sum.total, s.currency), n: sum.missing })
                      : money(sum.total, s.currency)}
                </span>
              </button>
            );
          })}
        </div>
        <p className="note no-print">
          {t("These stores have no price feed an app can read, so Woody opens their search for each line. Paste the product link and price you pick and they are saved per store, so you can compare.")}
        </p>
      </section>

      <section className="card">
        <h2>{t("Materials")}</h2>
        {materials.length === 0 ? (
          <p className="empty">{t("Nothing to buy yet. Add parts in the design view and the boards and sheets to buy show up here.")}</p>
        ) : (
          materials.map((line) => <Line key={`${line.key}:${store.id}`} line={line} project={project} store={store} />)
        )}
      </section>

      {hardware.length > 0 && (
        <section className="card">
          <h2>{t("Hardware")}</h2>
          <p className="note no-print">
            {t("What the joints in the assembly plan need. Screws come in boxes, so set the pack size and the price of a pack.")}{" "}
            <button className="link-btn" onClick={() => setView("plan")}>{t("Open plan")}</button>
          </p>
          {hardware.map((line) => (
            <Line key={`${line.key}:${store.id}`} line={line} project={project} store={store} />
          ))}
        </section>
      )}

      <section className="card">
        <h2>{t("Supplies")}</h2>
        {supplies.length === 0 && <p className="empty">{t("Screws, glue, hinges, finish: anything that is not cut from stock.")}</p>}
        {supplies.map((line) => (
          <Line key={`${line.key}:${store.id}`} line={line} project={project} store={store} />
        ))}
        <button className="btn no-print" onClick={addSupply}>
          <Icon name="plus" />
          {t("Add supply")}
        </button>
      </section>

      <section className="card total-card">
        <div>
          <h2>{t("Total at {store}", { store: store.name })}</h2>
          <p className="muted">
            {total.priced === 0
              ? t("Add prices to see what the trip costs.")
              : total.missing === 1
                ? t("1 line has no price yet.")
                : total.missing
                  ? t("{n} lines have no price yet.", { n: total.missing })
                  : t("Every line is priced.")}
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
  const [pack, setPack] = useState<string | null>(null);
  const isHardware = line.kind === "hardware";
  const packs = packsFor(line, product);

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

  const commitPack = (text: string) => {
    const n = Math.round(Number(text.trim()));
    if (text.trim() === "" || !Number.isFinite(n) || n < 1 || n > 100000) return;
    if (n !== (product?.pack ?? 1)) setProduct(line.key, store.id, { pack: n });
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

  const amount =
    line.unit === "m"
      ? `${fmt(line.amount)} m`
      : line.unit === "sheet"
        ? line.amount === 1
          ? t("1 sheet")
          : t("{n} sheets", { n: line.amount })
        : `${fmt(line.amount)} ${t("pc")}`;

  return (
    <div className="shop-line">
      <div className="shop-what">
        {supply ? (
          <div className="supply-edit">
            <label className="field grow">
              <span className="field-label">{t("Supply")}</span>
              <span className="field-input">
                <input type="text" value={supply.name} maxLength={80} placeholder={t("Wood screws 5 × 80")} onChange={(e) => updateSupply(supply.id, { name: e.target.value })} />
              </span>
            </label>
            <label className="field qty">
              <span className="field-label">{t("Qty")}</span>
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
            <button className="icon-btn no-print" onClick={() => removeSupply(supply.id)} aria-label={t("Remove {name}", { name: line.title })} title={t("Remove supply")}>
              <Icon name="trash" />
            </button>
          </div>
        ) : (
          <>
            <div className="shop-title">
              {line.color && <span className="swatch" style={{ background: line.color }} />}
              <strong>{line.title}</strong>
              {!isHardware && <span className="muted"> · {amount}</span>}
            </div>
            <div className="shop-detail">
              {isHardware && (product?.pack ?? 1) > 1 ? `${line.detail} → ${t("{packs} × pack of {pack}", { packs, pack: product?.pack ?? 1 })}` : line.detail}
            </div>
          </>
        )}
      </div>

      <div className="shop-links no-print">
        {line.search.trim() ? (
          <a className="btn" href={store.searchUrl(line.search)} target="_blank" rel="noopener noreferrer">
            {t("Search {store}", { store: store.name })}
            <Icon name="external" />
          </a>
        ) : (
          <button className="btn" disabled>
            {t("Search {store}", { store: store.name })}
          </button>
        )}
        {product?.url && (
          <a className="btn" href={product.url} target="_blank" rel="noopener noreferrer">
            {t("Open product")}
            <Icon name="external" />
          </a>
        )}
      </div>

      <div className="shop-fields">
        {stock && (
          <label className="field no-print" title={t("The words sent to the store's search")}>
            <span className="field-label">{t("Search words")}</span>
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
          <span className="field-label">{t("Product link at {store}", { store: store.name })}</span>
          <span className={`field-input ${linkError ? "invalid" : ""}`}>
            <input
              type="url"
              inputMode="url"
              value={link ?? product?.url ?? ""}
              placeholder={t("Paste from {host}", { host: store.host })}
              onChange={(e) => {
                setLink(e.target.value);
                setLinkError(false);
              }}
              onBlur={(e) => commitLink(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
            />
          </span>
          {linkError && <span className="field-error">{t("That is not a {host} link.", { host: store.host })}</span>}
        </label>
        {isHardware && (
          <label className="field pack" title={t("How many come in the box you buy")}>
            <span className="field-label">{t("Pack of")}</span>
            <span className="field-input">
              <input
                type="text"
                inputMode="numeric"
                value={pack ?? String(product?.pack ?? 1)}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  setPack(e.target.value);
                  commitPack(e.target.value);
                }}
                onBlur={() => setPack(null)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
              <span className="field-unit">{t("pc")}</span>
            </span>
          </label>
        )}
        <label className="field price">
          <span className="field-label">{isHardware ? t("Price per pack") : t(PRICE_LABEL[line.unit])}</span>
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
          <span className="field-label">{t("Total")}</span>
          <strong>{total === null ? "–" : money(total, store.currency)}</strong>
        </div>
      </div>
    </div>
  );
}
