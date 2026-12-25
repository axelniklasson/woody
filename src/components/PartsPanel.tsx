import { useMemo, useRef, useState, type MouseEvent } from "react";
import { useShallow } from "zustand/react/shallow";
import { t } from "../i18n";
import { findOverlaps } from "../lib/collide";
import { isMac } from "../lib/keys";
import { stockLabel } from "../lib/stock";
import { selectedIds, useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

export function PartsPanel() {
  const project = useProject();
  const selection = useStore(useShallow(selectedIds));
  const select = useStore((s) => s.select);
  const selectMany = useStore((s) => s.selectMany);
  const removeParts = useStore((s) => s.removeParts);
  const notify = useStore((s) => s.notify);
  // "Select several" makes a plain tap add to the selection: the way to do it without a keyboard.
  const [several, setSeveral] = useState(false);
  // Where a Shift-click range starts: the row clicked last without Shift.
  const anchor = useRef<string | null>(null);
  const addPart = useStore((s) => s.addPart);
  const stockId = useStore((s) => s.addStockId);
  const setStockId = useStore((s) => s.setAddStockId);
  const openDialog = useStore((s) => s.openDialog);
  const overlaps = useMemo(() => findOverlaps(project.parts), [project.parts]);

  const chosen = project.stock.some((s) => s.id === stockId) ? stockId : (project.stock[0]?.id ?? "");
  const lumber = project.stock.filter((s) => s.kind === "lumber");
  const sheets = project.stock.filter((s) => s.kind === "sheet");
  const chosenIds = new Set(selection);

  const onRowClick = (id: string, e: MouseEvent) => {
    const ids = project.parts.map((p) => p.id);
    const from = anchor.current ? ids.indexOf(anchor.current) : -1;
    if (e.shiftKey && from >= 0) {
      const to = ids.indexOf(id);
      return selectMany(ids.slice(Math.min(from, to), Math.max(from, to) + 1));
    }
    anchor.current = id;
    if (several || e.metaKey || e.ctrlKey) {
      return selectMany(chosenIds.has(id) ? selection.filter((other) => other !== id) : [...selection, id]);
    }
    select(id);
  };

  const choosing = selection.length > 1 || (several && selection.length > 0);
  const removeChosen = () => {
    removeParts(selection);
    setSeveral(false);
    if (selection.length > 1) notify(t("Deleted {n} parts", { n: selection.length }));
  };

  return (
    <div className="panel-section">
      <div className="add-block" data-tour="add">
      <div className="add-row">
        <select value={chosen} onChange={(e) => setStockId(e.target.value)} aria-label={t("Stock for the new part")}>
          <optgroup label={t("Lumber")}>
            {lumber.map((s) => (
              <option key={s.id} value={s.id}>{stockLabel(s)}</option>
            ))}
          </optgroup>
          <optgroup label={t("Sheets")}>
            {sheets.map((s) => (
              <option key={s.id} value={s.id}>{stockLabel(s)}</option>
            ))}
          </optgroup>
        </select>
        <button
          className="btn primary"
          onClick={() => addPart(chosen)}
        >
          <Icon name="plus" />
          {t("Add")}
        </button>
      </div>
      <button className="btn wide" onClick={() => openDialog("templates")}>
        {t("Start from a template")}
      </button>
      </div>

      {/* One row that turns into the selection's count and Delete, so the list under it never jumps. */}
      <div className="list-head">
        <h3 className="section-title first">
          {choosing ? (
            selection.length === 1 ? t("1 selected") : t("{n} selected", { n: selection.length })
          ) : (
            <>
              {t("Parts")} <span className="count">{project.parts.length}</span>
            </>
          )}
        </h3>
        {choosing && (
          <button className="btn danger" onClick={removeChosen}>
            <Icon name="trash" />
            {t("Delete")}
          </button>
        )}
        {project.parts.length > 1 && (
          <button
            className="link-btn"
            aria-pressed={several}
            title={t("Or hold Shift or {key} and click", { key: isMac ? "⌘" : "Ctrl" })}
            onClick={() => {
              if (several) selectMany([]);
              setSeveral(!several);
            }}
          >
            {several ? t("Done") : t("Select several")}
          </button>
        )}
      </div>
      {project.parts.length === 0 ? (
        <p className="empty">{t("No parts yet. Pick a stock size above and press Add.")}</p>
      ) : (
        <ul className="part-list">
          {project.parts.map((part) => {
            const stock = project.stock.find((s) => s.id === part.stockId);
            return (
              <li key={part.id}>
                <button
                  className={`part-row ${chosenIds.has(part.id) ? "on" : ""}`}
                  aria-pressed={chosenIds.has(part.id)}
                  onClick={(e) => onRowClick(part.id, e)}
                >
                  {several && <span className={`row-check ${chosenIds.has(part.id) ? "on" : ""}`} aria-hidden="true" />}
                  <span className="swatch" style={{ background: stock?.color }} />
                  <span className="part-name">{part.name}</span>
                  {overlaps.has(part.id) && (
                    <span className="part-flag" title={t("Overlaps another part")}>
                      <Icon name="alert" />
                    </span>
                  )}
                  <span className="part-size">
                    {fmt(part.length)} × {fmt(part.width)} × {fmt(part.thickness)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
