import { useMemo } from "react";
import { t } from "../i18n";
import { findOverlaps } from "../lib/collide";
import { stockLabel } from "../lib/stock";
import { useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

export function PartsPanel() {
  const project = useProject();
  const selectedId = useStore((s) => s.selectedId);
  const select = useStore((s) => s.select);
  const addPart = useStore((s) => s.addPart);
  const stockId = useStore((s) => s.addStockId);
  const setStockId = useStore((s) => s.setAddStockId);
  const openDialog = useStore((s) => s.openDialog);
  const overlaps = useMemo(() => findOverlaps(project.parts), [project.parts]);

  const chosen = project.stock.some((s) => s.id === stockId) ? stockId : (project.stock[0]?.id ?? "");
  const lumber = project.stock.filter((s) => s.kind === "lumber");
  const sheets = project.stock.filter((s) => s.kind === "sheet");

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

      <h3 className="section-title">
        {t("Parts")} <span className="count">{project.parts.length}</span>
      </h3>
      {project.parts.length === 0 ? (
        <p className="empty">{t("No parts yet. Pick a stock size above and press Add.")}</p>
      ) : (
        <ul className="part-list">
          {project.parts.map((part) => {
            const stock = project.stock.find((s) => s.id === part.stockId);
            return (
              <li key={part.id}>
                <button
                  className={`part-row ${part.id === selectedId ? "on" : ""}`}
                  onClick={() => select(part.id)}
                >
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
