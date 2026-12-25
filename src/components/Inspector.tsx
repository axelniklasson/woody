import type { EndCut, Part, Vec3 } from "../types";
import { cutsCollide, MAX_CUT_ANGLE, partBounds, rotateAboutWorldAxis, round } from "../lib/geometry";
import { stockLabel } from "../lib/stock";
import { useProject, useSelectedPart, useStore } from "../store";
import { Icon, NumberField, TextField } from "./ui";

const AXES = ["X", "Y", "Z"] as const;

export function Inspector() {
  const project = useProject();
  const part = useSelectedPart();
  const updatePart = useStore((s) => s.updatePart);
  const setPartStock = useStore((s) => s.setPartStock);
  const duplicatePart = useStore((s) => s.duplicatePart);
  const removePart = useStore((s) => s.removePart);

  if (!part) {
    return (
      <div className="panel-section">
        <p className="empty">Select a part to edit its size, end cuts and position.</p>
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
      <TextField label="Name" value={part.name} onChange={(name) => set({ name }, "name")} />
      <label className="field">
        <span className="field-label">Cut from</span>
        <span className="field-input">
          <select value={part.stockId} onChange={(e) => setPartStock(part.id, e.target.value)}>
            {project.stock.map((s) => (
              <option key={s.id} value={s.id}>{stockLabel(s)}</option>
            ))}
          </select>
        </span>
      </label>

      <h3 className="section-title">Size</h3>
      <div className="grid-3">
        <NumberField label="Length" value={part.length} min={1} onChange={(length) => set({ length }, "length")} />
        <NumberField
          label="Width"
          value={part.width}
          min={1}
          disabled={!sheet}
          title={sheet ? undefined : "Set by the stock this board is cut from"}
          onChange={(width) => set({ width }, "width")}
        />
        <NumberField label="Thick" value={part.thickness} disabled title="Set by the stock" onChange={() => {}} />
      </div>
      {sheet && (
        <label className="check">
          <input type="checkbox" checked={part.grainLock} onChange={(e) => updatePart(part.id, { grainLock: e.target.checked })} />
          Keep grain along the length
        </label>
      )}

      <h3 className="section-title">End cuts</h3>
      <CutEditor label="Start" cut={part.startCut} onChange={(startCut, f) => set({ startCut }, `start${f}`)} />
      <CutEditor label="End" cut={part.endCut} onChange={(endCut, f) => set({ endCut }, `end${f}`)} />
      {cutsCollide(part) ? (
        <p className="note danger">These cuts cross each other. Make the board longer or the angles smaller.</p>
      ) : (
        <p className="note">Length is measured long point to long point. Flip moves the long point to the other edge.</p>
      )}

      <h3 className="section-title">Position</h3>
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
        Drop to floor
      </button>

      <h3 className="section-title">Rotation</h3>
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
            title={`Turn 90° around the ${axis} axis`}
            onClick={() => updatePart(part.id, { rotation: rotateAboutWorldAxis(part.rotation, i as 0 | 1 | 2, 90) })}
          >
            Turn {axis}
          </button>
        ))}
      </div>

      <div className="inspector-actions">
        <button className="btn" onClick={() => duplicatePart(part.id)}>
          <Icon name="copy" />
          Duplicate
        </button>
        <button className="btn danger" onClick={() => removePart(part.id)}>
          <Icon name="trash" />
          Delete
        </button>
      </div>
    </div>
  );
}

function CutEditor({ label, cut, onChange }: { label: string; cut: EndCut; onChange(cut: EndCut, field: string): void }) {
  const angled = cut.miter !== 0 || cut.bevel !== 0;
  return (
    <div className="cut-row">
      <span className="cut-label">{label}</span>
      <NumberField
        label="Miter"
        unit="°"
        value={Math.abs(cut.miter)}
        min={0}
        max={MAX_CUT_ANGLE}
        step={0.5}
        title="Saw table angle: a cut across the width"
        onChange={(v) => onChange({ ...cut, miter: cut.miter < 0 ? -v : v }, "miter")}
      />
      <NumberField
        label="Bevel"
        unit="°"
        value={Math.abs(cut.bevel)}
        min={0}
        max={MAX_CUT_ANGLE}
        step={0.5}
        title="Blade tilt: a cut through the thickness"
        onChange={(v) => onChange({ ...cut, bevel: cut.bevel < 0 ? -v : v }, "bevel")}
      />
      <button
        className="icon-btn"
        disabled={!angled}
        title="Flip the cut to lean the other way"
        aria-label={`Flip ${label.toLowerCase()} cut`}
        onClick={() => onChange({ miter: -cut.miter, bevel: -cut.bevel }, "flip")}
      >
        <Icon name="flip" />
      </button>
    </div>
  );
}
