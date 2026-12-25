import { useState } from "react";
import type { Stock } from "../types";
import { useProject, useStore } from "../store";
import { Icon, NumberField, TextField } from "./ui";

export function StockPanel() {
  const project = useProject();
  const updateProject = useStore((s) => s.updateProject);
  const addStock = useStore((s) => s.addStock);

  return (
    <div className="panel-section">
      <h3 className="section-title first">Workshop settings</h3>
      <div className="grid-2">
        <NumberField label="Blade kerf" value={project.kerf} min={0} max={20} step={0.5} title="Width of the saw cut, lost between parts" onChange={(kerf) => updateProject({ kerf })} />
        <NumberField label="Snap grid" value={project.grid} min={0} max={500} title="Parts land on this grid when dragged. 0 turns it off." onChange={(grid) => updateProject({ grid })} />
      </div>

      <h3 className="section-title">Lumber</h3>
      {project.stock.filter((s) => s.kind === "lumber").map((s) => (
        <StockRow key={s.id} stock={s} />
      ))}
      <button className="btn wide" onClick={() => addStock("lumber")}>
        <Icon name="plus" />
        Add lumber size
      </button>

      <h3 className="section-title">Sheets</h3>
      {project.stock.filter((s) => s.kind === "sheet").map((s) => (
        <StockRow key={s.id} stock={s} />
      ))}
      <button className="btn wide" onClick={() => addStock("sheet")}>
        <Icon name="plus" />
        Add sheet size
      </button>
    </div>
  );
}

function StockRow({ stock }: { stock: Stock }) {
  const updateStock = useStore((s) => s.updateStock);
  const removeStock = useStore((s) => s.removeStock);
  const used = useStore((s) => s.projects[s.currentId].parts.filter((p) => p.stockId === stock.id).length);
  const only = useStore((s) => s.projects[s.currentId].stock.length <= 1);
  const [open, setOpen] = useState(false);
  const [lengths, setLengths] = useState<string | null>(null);
  const sheet = stock.kind === "sheet";

  const commitLengths = (text: string) => {
    const parsed = text
      .split(/[,;\s]+/)
      .map((t) => Number(t))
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
          {used > 0 && ` · ${used} used`}
        </span>
      </button>
      {open && (
        <div className="stock-body">
          <TextField label="Name" value={stock.name} onChange={(name) => updateStock(stock.id, { name })} />
          <div className="grid-2">
            <NumberField label="Thickness" value={stock.thickness} min={1} onChange={(thickness) => updateStock(stock.id, { thickness })} />
            <NumberField label={sheet ? "Sheet width" : "Width"} value={stock.width} min={1} onChange={(width) => updateStock(stock.id, { width })} />
          </div>
          {sheet ? (
            <NumberField label="Sheet length" value={stock.lengths[0] ?? 2440} min={1} onChange={(length) => updateStock(stock.id, { lengths: [length] })} />
          ) : (
            <label className="field" title="The lengths the yard sells, separated by commas">
              <span className="field-label">Lengths sold</span>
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
          <div className="stock-foot">
            <label className="color-pick">
              <input type="color" value={stock.color} onChange={(e) => updateStock(stock.id, { color: e.target.value })} />
              Colour
            </label>
            <button
              className="btn danger"
              disabled={used > 0 || only}
              title={used > 0 ? "Parts are still cut from this stock" : undefined}
              onClick={() => removeStock(stock.id)}
            >
              <Icon name="trash" />
              Remove
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
