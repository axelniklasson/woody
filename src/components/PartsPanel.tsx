import { useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import type { Layer, Part } from "../types";
import { useShallow } from "zustand/react/shallow";
import { t } from "../i18n";
import { findOverlaps } from "../lib/collide";
import { isMac } from "../lib/keys";
import { stockLabel } from "../lib/stock";
import { selectedIds, useProject, useStore } from "../store";
import { fmt, Icon, NumberField } from "./ui";

/** The choice in the stock list that opens the fields for a size of your own. */
const CUSTOM = "custom";

export function PartsPanel() {
  const project = useProject();
  const selection = useStore(useShallow(selectedIds));
  const select = useStore((s) => s.select);
  const selectMany = useStore((s) => s.selectMany);
  const removeParts = useStore((s) => s.removeParts);
  const groupParts = useStore((s) => s.groupParts);
  const notify = useStore((s) => s.notify);
  // "Select several" makes a plain tap add to the selection: the way to do it without a keyboard.
  const [several, setSeveral] = useState(false);
  // Where a Shift-click range starts: the row clicked last without Shift.
  const anchor = useRef<string | null>(null);
  const addPart = useStore((s) => s.addPart);
  const addCustomPart = useStore((s) => s.addCustomPart);
  // A size typed in by hand, for a board that is not among the project's materials.
  const [custom, setCustom] = useState<{ thickness: number; width: number; keep: boolean } | null>(null);
  const stockId = useStore((s) => s.addStockId);
  const setStockId = useStore((s) => s.setAddStockId);
  const openDialog = useStore((s) => s.openDialog);
  const overlaps = useMemo(() => findOverlaps(project.parts), [project.parts]);

  const chosen = project.stock.some((s) => s.id === stockId) ? stockId : (project.stock[0]?.id ?? "");
  const lumber = project.stock.filter((s) => s.kind === "lumber");
  const sheets = project.stock.filter((s) => s.kind === "sheet");
  const chosenIds = new Set(selection);

  // Layers first, each with its parts, then the parts that are in no layer.
  const layers = project.layers.map((layer) => ({ layer, parts: project.parts.filter((p) => p.layerId === layer.id) }));
  const known = new Set(project.layers.map((l) => l.id));
  const loose = project.parts.filter((p) => !p.layerId || !known.has(p.layerId));

  /** Add these parts to the selection, or take them out if they are all in it already. */
  const toggle = (ids: string[]) =>
    selectMany(ids.every((id) => chosenIds.has(id)) ? selection.filter((id) => !ids.includes(id)) : [...new Set([...selection, ...ids])]);

  const onRowClick = (id: string, e: MouseEvent) => {
    // A Shift-click range runs over the rows as they are listed, skipping folded layers.
    const ids = [...layers.flatMap((g) => (g.layer.collapsed ? [] : g.parts)), ...loose].map((p) => p.id);
    const from = anchor.current ? ids.indexOf(anchor.current) : -1;
    if (e.shiftKey && from >= 0) {
      const to = ids.indexOf(id);
      return selectMany(ids.slice(Math.min(from, to), Math.max(from, to) + 1));
    }
    anchor.current = id;
    if (several || e.metaKey || e.ctrlKey) return toggle([id]);
    select(id);
  };

  const onLayerClick = (ids: string[], e: MouseEvent) => {
    if (several || e.shiftKey || e.metaKey || e.ctrlKey) return toggle(ids);
    selectMany(ids);
  };

  const row = (part: Part) => {
    const stock = project.stock.find((s) => s.id === part.stockId);
    return (
      <li key={part.id}>
        <button className={`part-row ${chosenIds.has(part.id) ? "on" : ""}`} aria-pressed={chosenIds.has(part.id)} onClick={(e) => onRowClick(part.id, e)}>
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
        <select
          value={custom ? CUSTOM : chosen}
          onChange={(e) => {
            if (e.target.value !== CUSTOM) setStockId(e.target.value);
            setCustom(e.target.value === CUSTOM ? { thickness: 45, width: 25, keep: false } : null);
          }}
          aria-label={t("Stock for the new part")}
        >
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
          <option value={CUSTOM}>{t("Custom size…")}</option>
        </select>
        <button
          className="btn primary"
          onClick={() => {
            if (!custom) return addPart(chosen);
            addCustomPart(custom.thickness, custom.width, custom.keep);
            setCustom(null);
          }}
        >
          <Icon name="plus" />
          {t("Add")}
        </button>
      </div>
      {custom && (
        <div className="custom-size">
          <div className="grid-2">
            <NumberField label={t("Thickness")} value={custom.thickness} min={1} max={500} onChange={(thickness) => setCustom({ ...custom, thickness })} />
            <NumberField label={t("Width")} value={custom.width} min={1} max={1000} onChange={(width) => setCustom({ ...custom, width })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={custom.keep} onChange={(e) => setCustom({ ...custom, keep: e.target.checked })} />
            {t("Keep this size for new projects too")}
          </label>
        </div>
      )}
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
          <>
            <button
              className="btn"
              title={t("Group the selected parts into a layer")}
              onClick={() => {
                groupParts(selection);
                setSeveral(false);
              }}
            >
              <Icon name="layers" />
              {t("Group")}
            </button>
            <button className="icon-btn small danger" title={t("Delete")} aria-label={t("Delete")} onClick={removeChosen}>
              <Icon name="trash" />
            </button>
          </>
        )}
        {project.parts.length > 1 && (!choosing || several) && (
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
        <>
          {layers.map(({ layer, parts }) => (
            <LayerGroup
              key={layer.id}
              layer={layer}
              count={parts.length}
              on={parts.length > 0 && parts.every((p) => chosenIds.has(p.id))}
              onPick={(e) => onLayerClick(parts.map((p) => p.id), e)}
            >
              {parts.map(row)}
            </LayerGroup>
          ))}
          {layers.length > 0 && loose.length > 0 && <h4 className="layer-rest">{t("Not in a layer")}</h4>}
          <ul className="part-list">{loose.map(row)}</ul>
        </>
      )}
    </div>
  );
}

interface LayerGroupProps {
  layer: Layer;
  count: number;
  /** Every part of the layer is selected. */
  on: boolean;
  onPick(e: MouseEvent): void;
  children: ReactNode;
}

/** A layer in the parts list: a heading that selects, folds, hides and renames it, over its parts. */
function LayerGroup({ layer, count, on, onPick, children }: LayerGroupProps) {
  const updateLayer = useStore((s) => s.updateLayer);
  const removeLayer = useStore((s) => s.removeLayer);
  const [naming, setNaming] = useState(false);

  return (
    <section className={`layer ${layer.hidden ? "is-hidden" : ""}`}>
      <div className={`layer-head ${on ? "on" : ""}`}>
        <button
          className={`icon-btn small fold ${layer.collapsed ? "closed" : ""}`}
          aria-expanded={!layer.collapsed}
          aria-label={layer.collapsed ? t("Unfold layer") : t("Fold layer")}
          onClick={() => updateLayer(layer.id, { collapsed: !layer.collapsed })}
        >
          <Icon name="chevron" />
        </button>
        {naming ? (
          <>
            <input
              className="layer-input"
              autoFocus
              defaultValue={layer.name}
              aria-label={t("Layer name")}
              onFocus={(e) => e.target.select()}
              onBlur={(e) => {
                const name = e.target.value.trim().slice(0, 60);
                if (name && name !== layer.name) updateLayer(layer.id, { name });
                setNaming(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
                if (e.key === "Escape") {
                  e.currentTarget.value = layer.name;
                  e.currentTarget.blur();
                }
                e.stopPropagation();
              }}
            />
            {/* Keeping the press from taking focus lets the click land before the field closes. */}
            <button className="link-btn" title={t("Take the layer away and keep its parts")} onMouseDown={(e) => e.preventDefault()} onClick={() => removeLayer(layer.id)}>
              {t("Ungroup")}
            </button>
          </>
        ) : (
          <>
            <button className="layer-name" aria-pressed={on} title={t("Select the parts in this layer")} onClick={onPick} onDoubleClick={() => setNaming(true)}>
              <span className="part-name">{layer.name}</span>
              <span className="count">{count}</span>
            </button>
            <button className="icon-btn small quiet" title={t("Rename or ungroup")} aria-label={t("Rename or ungroup")} onClick={() => setNaming(true)}>
              <Icon name="pencil" />
            </button>
          </>
        )}
        <button
          className="icon-btn small"
          aria-pressed={!!layer.hidden}
          title={layer.hidden ? t("Show layer") : t("Hide layer")}
          aria-label={layer.hidden ? t("Show layer") : t("Hide layer")}
          onClick={() => updateLayer(layer.id, { hidden: !layer.hidden })}
        >
          <Icon name={layer.hidden ? "eyeOff" : "eye"} />
        </button>
      </div>
      {!layer.collapsed && <ul className="part-list">{children}</ul>}
    </section>
  );
}
