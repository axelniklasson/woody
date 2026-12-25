import { useState } from "react";
import type { Finish, Stock } from "../types";
import { t } from "../i18n";
import { finishColor, FINISHES, isBuiltInStock } from "../lib/stock";
import { useProject, useStore } from "../store";
import { Icon, NumberField, TextField } from "./ui";

export function StockPanel() {
  const project = useProject();
  const updateProject = useStore((s) => s.updateProject);
  const addStock = useStore((s) => s.addStock);

  return (
    <div className="panel-section">
      <h3 className="section-title first">{t("Workshop settings")}</h3>
      <div className="grid-2">
        <NumberField label={t("Blade kerf")} value={project.kerf} min={0} max={20} step={0.5} title={t("Width of the saw cut, lost between parts")} onChange={(kerf) => updateProject({ kerf })} />
        <NumberField label={t("Snap grid")} value={project.grid} min={0} max={500} title={t("Parts land on this grid when dragged. 0 turns it off.")} onChange={(grid) => updateProject({ grid })} />
      </div>

      <h3 className="section-title">{t("Lumber")}</h3>
      {project.stock.filter((s) => s.kind === "lumber").map((s) => (
        <StockRow key={s.id} stock={s} />
      ))}
      <button className="btn wide" onClick={() => addStock("lumber")}>
        <Icon name="plus" />
        {t("Add lumber size")}
      </button>

      <h3 className="section-title">{t("Sheets")}</h3>
      {project.stock.filter((s) => s.kind === "sheet").map((s) => (
        <StockRow key={s.id} stock={s} />
      ))}
      <button className="btn wide" onClick={() => addStock("sheet")}>
        <Icon name="plus" />
        {t("Add sheet size")}
      </button>
    </div>
  );
}

function StockRow({ stock }: { stock: Stock }) {
  const updateStock = useStore((s) => s.updateStock);
  const removeStock = useStore((s) => s.removeStock);
  const used = useStore((s) => s.projects[s.currentId].parts.filter((p) => p.stockId === stock.id).length);
  const only = useStore((s) => s.projects[s.currentId].stock.length <= 1);
  const kept = useStore((s) => s.myStock.some((mine) => mine.id === stock.id));
  const keepStock = useStore((s) => s.keepStock);
  const [open, setOpen] = useState(false);
  const [lengths, setLengths] = useState<string | null>(null);
  const sheet = stock.kind === "sheet";

  const commitLengths = (text: string) => {
    const parsed = text
      .split(/[,;\s]+/)
      .map((piece) => Number(piece))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length) updateStock(stock.id, { lengths: [...new Set(parsed)].sort((a, b) => a - b) });
  };

  return (
    <div className={`stock-row ${open ? "open" : ""}`}>
      <button className="stock-head" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        <span className="swatch" style={{ background: stock.color }} />
        <span className="part-name">{stock.name}</span>
        <span className="part-size">
          {sheet ? `${stock.thickness} · ${stock.width} × ${stock.lengths[0] ?? 0}` : `${stock.thickness} × ${stock.width}`}
          {used > 0 && ` · ${t("{n} used", { n: used })}`}
        </span>
      </button>
      {open && (
        <div className="stock-body">
          <TextField label={t("Name")} value={stock.name} onChange={(name) => updateStock(stock.id, { name })} />
          <div className="grid-2">
            <NumberField label={t("Thickness")} value={stock.thickness} min={1} onChange={(thickness) => updateStock(stock.id, { thickness })} />
            <NumberField label={sheet ? t("Sheet width") : t("Width")} value={stock.width} min={1} onChange={(width) => updateStock(stock.id, { width })} />
          </div>
          {sheet ? (
            <NumberField label={t("Sheet length")} value={stock.lengths[0] ?? 2440} min={1} onChange={(length) => updateStock(stock.id, { lengths: [length] })} />
          ) : (
            <label className="field" title={t("The lengths the yard sells, separated by commas")}>
              <span className="field-label">{t("Lengths sold")}</span>
              <span className="field-input">
                <input
                  type="text"
                  inputMode="numeric"
                  value={lengths ?? stock.lengths.join(", ")}
                  onChange={(e) => setLengths(e.target.value)}
                  onBlur={(e) => {
                    commitLengths(e.target.value);
                    setLengths(null);
                  }}
                />
                <span className="field-unit">mm</span>
              </span>
            </label>
          )}
          <label className="field">
            <span className="field-label">{t("Finish")}</span>
            <span className="field-input">
              <select
                value={stock.finish ?? "untreated"}
                onChange={(e) => {
                  const finish = e.target.value as Finish;
                  updateStock(stock.id, { finish, color: finishColor(stock, finish) });
                }}
              >
                {FINISHES.map((f) => (
                  <option key={f.id} value={f.id}>{t(f.label)}</option>
                ))}
              </select>
            </span>
          </label>
          {!isBuiltInStock(stock.id) && (
            <label className="check">
              <input type="checkbox" checked={kept} onChange={(e) => keepStock(stock, e.target.checked)} />
              {t("Start new projects with this size")}
            </label>
          )}
          <div className="stock-foot">
            <label className="color-pick">
              <input type="color" value={stock.color} onChange={(e) => updateStock(stock.id, { color: e.target.value })} />
              {t("Colour")}
            </label>
            <button
              className="btn danger"
              disabled={used > 0 || only}
              title={used > 0 ? t("Parts are still cut from this stock") : undefined}
              onClick={() => removeStock(stock.id)}
            >
              <Icon name="trash" />
              {t("Remove")}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
