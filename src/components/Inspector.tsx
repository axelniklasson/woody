import { useEffect, useRef } from "react";
import type { EndCut, Part, Vec3 } from "../types";
import { t } from "../i18n";
import { cutsCollide, MAX_CUT_ANGLE, partBounds, rotateAboutWorldAxis, round } from "../lib/geometry";
import { stockLabel } from "../lib/stock";
import { useShallow } from "zustand/react/shallow";
import { selectedIds, useProject, useSelectedPart, useStore } from "../store";
import { Icon, NumberField, TextField } from "./ui";

const AXES = ["X", "Y", "Z"] as const;

/** Which layer the given parts are in, with the choice to move them to another, a new one or none. */
function LayerPicker({ ids }: { ids: string[] }) {
  const project = useProject();
  const setLayer = useStore((s) => s.setLayer);
  const groupParts = useStore((s) => s.groupParts);
  const known = new Set(project.layers.map((l) => l.id));
  const inLayers = new Set(project.parts.filter((p) => ids.includes(p.id)).map((p) => (p.layerId && known.has(p.layerId) ? p.layerId : "")));
  const value = inLayers.size === 1 ? [...inLayers][0] : "mixed";

  return (
    <label className="field">
      <span className="field-label">{t("Layer")}</span>
      <span className="field-input">
        <select
          value={value}
          onChange={(e) => {
            const to = e.target.value;
            if (to === "new") groupParts(ids);
            else setLayer(ids, to || null);
          }}
        >
          {value === "mixed" && <option value="mixed" disabled>{t("Different layers")}</option>}
          <option value="">{t("No layer")}</option>
          {project.layers.map((l) => (
            <option key={l.id} value={l.id}>{l.name}</option>
          ))}
          <option value="new">{t("New layer")}</option>
        </select>
      </span>
    </label>
  );
}

export function Inspector() {
  const project = useProject();
  const part = useSelectedPart();
  const updatePart = useStore((s) => s.updatePart);
  const setPartStock = useStore((s) => s.setPartStock);
  const duplicatePart = useStore((s) => s.duplicatePart);
  const removePart = useStore((s) => s.removePart);
  const removeParts = useStore((s) => s.removeParts);
  const selectMany = useStore((s) => s.selectMany);
  const notify = useStore((s) => s.notify);
  const several = useStore(useShallow(selectedIds));

  if (several.length > 1) {
    return (
      <div className="panel-section">
        <p className="empty">{t("{n} parts selected. Select one on its own to edit it.", { n: several.length })}</p>
        <LayerPicker ids={several} />
        <div className="inspector-actions">
          <button className="btn" onClick={() => selectMany([])}>
            {t("Deselect")}
          </button>
          <button
            className="btn danger"
            onClick={() => {
              removeParts(several);
              notify(t("Deleted {n} parts", { n: several.length }));
            }}
          >
            <Icon name="trash" />
            {t("Delete")}
          </button>
        </div>
      </div>
    );
  }

  if (!part) {
    return (
      <div className="panel-section">
        <p className="empty">{t("Select a part to edit its size, end cuts and position.")}</p>
      </div>
    );
  }

  const stock = project.stock.find((s) => s.id === part.stockId);
  const sheet = stock?.kind === "sheet";
  const set = (patch: Partial<Part>, field: string) => updatePart(part.id, patch, { coalesce: `${part.id}:${field}` });
  const setVec = (key: "position" | "rotation", axis: number, value: number) => {
    const next = [...part[key]] as Vec3;
    next[axis] = value;
    set({ [key]: next }, `${key}${axis}`);
  };

  return (
    <div className="panel-section inspector">
      <TextField label={t("Name")} value={part.name} onChange={(name) => set({ name }, "name")} />
      <label className="field">
        <span className="field-label">{t("Cut from")}</span>
        <span className="field-input">
          <select value={part.stockId} onChange={(e) => setPartStock(part.id, e.target.value)}>
            {project.stock.map((s) => (
              <option key={s.id} value={s.id}>{stockLabel(s)}</option>
            ))}
          </select>
        </span>
      </label>

      <LayerPicker ids={[part.id]} />

      <h3 className="section-title">{t("Size")}</h3>
      <div className="grid-3">
        <NumberField label={t("Length")} value={part.length} min={1} onChange={(length) => set({ length }, "length")} />
        <NumberField
          label={t("Width")}
          value={part.width}
          min={1}
          disabled={!sheet}
          title={sheet ? undefined : t("Set by the stock this board is cut from")}
          onChange={(width) => set({ width }, "width")}
        />
        <NumberField label={t("Thick")} value={part.thickness} disabled title={t("Set by the stock")} onChange={() => {}} />
      </div>
      {sheet && (
        <label className="check">
          <input type="checkbox" checked={part.grainLock} onChange={(e) => updatePart(part.id, { grainLock: e.target.checked })} />
          {t("Keep grain along the length")}
        </label>
      )}

      <h3 className="section-title">{t("End cuts")}</h3>
      <EndCuts part={part} set={set} />
      {cutsCollide(part) ? (
        <p className="note danger">{t("These cuts cross each other. Make the board longer or the angles smaller.")}</p>
      ) : (
        <p className="note">{t("Length is measured long point to long point. Flip moves the long point to the other edge.")}</p>
      )}

      <h3 className="section-title">{t("Position")}</h3>
      <div className="grid-3">
        {AXES.map((axis, i) => (
          <NumberField key={axis} label={axis} value={part.position[i]} onChange={(v) => setVec("position", i, v)} />
        ))}
      </div>
      <button
        className="btn wide"
        onClick={() => {
          const lowest = partBounds(part).min[1];
          set({ position: [part.position[0], round(part.position[1] - lowest), part.position[2]] }, "drop");
        }}
      >
        <Icon name="down" />
        {t("Drop to floor")}
      </button>

      <h3 className="section-title">{t("Rotation")}</h3>
      <div className="grid-3">
        {AXES.map((axis, i) => (
          <NumberField key={axis} label={axis} unit="°" value={part.rotation[i]} min={-360} max={360} step={5} onChange={(v) => setVec("rotation", i, v)} />
        ))}
      </div>
      <div className="grid-3">
        {AXES.map((axis, i) => (
          <button
            key={axis}
            className="btn"
            title={t("Turn 90° around the {axis} axis", { axis })}
            onClick={() => updatePart(part.id, { rotation: rotateAboutWorldAxis(part.rotation, i as 0 | 1 | 2, 90) })}
          >
            {t("Turn {axis}", { axis })}
          </button>
        ))}
      </div>

      <div className="inspector-actions">
        <button className="btn" onClick={() => duplicatePart(part.id)}>
          <Icon name="copy" />
          {t("Duplicate")}
        </button>
        <button className="btn danger" onClick={() => removePart(part.id)}>
          <Icon name="trash" />
          {t("Delete")}
        </button>
      </div>
    </div>
  );
}

type End = "start" | "end";

/** The cuts on the two ends. Pointing at a row, or typing in it, marks that end of the part in the 3D view. */
function EndCuts({ part, set }: { part: Part; set(patch: Partial<Part>, field: string): void }) {
  const setEndHint = useStore((s) => s.setEndHint);
  // The row under the pointer wins over the row being typed in, which shows again when the pointer leaves.
  const at = useRef<{ over: End | null; focused: End | null }>({ over: null, focused: null });
  const mark = (change: Partial<{ over: End | null; focused: End | null }>) => {
    Object.assign(at.current, change);
    setEndHint(at.current.over ?? at.current.focused);
  };
  useEffect(() => () => setEndHint(null), [setEndHint]);
  return (
    <>
      <CutEditor end="start" label={t("Start")} flipLabel={t("Flip start cut")} cut={part.startCut} onMark={mark} onChange={(startCut, f) => set({ startCut }, `start${f}`)} />
      <CutEditor end="end" label={t("End")} flipLabel={t("Flip end cut")} cut={part.endCut} onMark={mark} onChange={(endCut, f) => set({ endCut }, `end${f}`)} />
    </>
  );
}

interface CutEditorProps {
  end: End;
  label: string;
  flipLabel: string;
  cut: EndCut;
  onMark(change: Partial<{ over: End | null; focused: End | null }>): void;
  onChange(cut: EndCut, field: string): void;
}

function CutEditor({ end, label, flipLabel, cut, onMark, onChange }: CutEditorProps) {
  const angled = cut.miter !== 0 || cut.bevel !== 0;
  return (
    <div
      className="cut-row"
      onPointerEnter={() => onMark({ over: end })}
      onPointerLeave={() => onMark({ over: null })}
      onFocus={() => onMark({ focused: end })}
      onBlur={() => onMark({ focused: null })}
    >
      <span className="cut-label">{label}</span>
      <NumberField
        label={t("Miter")}
        unit="°"
        value={Math.abs(cut.miter)}
        min={0}
        max={MAX_CUT_ANGLE}
        step={0.5}
        title={t("Saw table angle: a cut across the width")}
        onChange={(v) => onChange({ ...cut, miter: cut.miter < 0 ? -v : v }, "miter")}
      />
      <NumberField
        label={t("Bevel")}
        unit="°"
        value={Math.abs(cut.bevel)}
        min={0}
        max={MAX_CUT_ANGLE}
        step={0.5}
        title={t("Blade tilt: a cut through the thickness")}
        onChange={(v) => onChange({ ...cut, bevel: cut.bevel < 0 ? -v : v }, "bevel")}
      />
      <button
        className="icon-btn"
        disabled={!angled}
        title={t("Flip the cut to lean the other way")}
        aria-label={flipLabel}
        onClick={() => onChange({ miter: -cut.miter, bevel: -cut.bevel }, "flip")}
      >
        <Icon name="flip" />
      </button>
    </div>
  );
}
