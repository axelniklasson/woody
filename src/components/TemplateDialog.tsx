import { useEffect, useRef, useState } from "react";
import type { Stock } from "../types";
import { t } from "../i18n";
import { buildCabin, buildRoof, buildShelter, type RoofKind } from "../lib/buildings";
import { customLumber, stockLabel, type Built } from "../lib/stock";
import { checkCabin, checkRoof, checkShelter, DEFAULT_LOADING, SNOW_LOADS, type Check, type Loading, type Mode, type Roofing } from "../lib/structure";
import { buildBox, buildTable } from "../lib/templates";
import { useProject, useStore } from "../store";
import { drawTemplateImage, templateImage } from "./templateImages";
import { fmt, Icon, Modal, NumberField } from "./ui";

type CabinKind = "shed" | "garage" | "sauna";
type ShelterKind = "bikeShed" | "carport";
type Kind = "table" | "box" | CabinKind | ShelterKind | "roof";

const KINDS: Kind[] = ["table", "box", "shed", "garage", "sauna", "bikeShed", "carport", "roof"];

/** What a framed building is made from and how big; stock is held by id, "" for none. */
interface CabinForm {
  length: number;
  depth: number;
  wallHeight: number;
  roof: RoofKind;
  pitch: number;
  overhang: number;
  door: "front" | "end" | "";
  doorWidth: number;
  doorHeight: number;
  studSpacing: number;
  rafterSpacing: number;
  stud: string;
  rafter: string;
  batten: string;
  joist: string;
  panel: string;
  benchFrame: string;
  benchSlat: string;
}

interface ShelterForm {
  length: number;
  depth: number;
  height: number;
  pitch: number;
  overhang: number;
  rafterSpacing: number;
  post: string;
  beam: string;
  rafter: string;
  batten: string;
  rail: string;
}

interface RoofForm {
  kind: RoofKind;
  length: number;
  span: number;
  pitch: number;
  overhang: number;
  rafterSpacing: number;
  rafter: string;
  batten: string;
}

/** A result to add, with how its timber stands up to the loads if it is a building; or why the measurements do not work. */
type Outcome = { build: () => Built; checks?: (loading: Loading) => Check[] } | { problem: string };

export function TemplateDialog() {
  const project = useProject();
  const openDialog = useStore((s) => s.openDialog);
  const onClose = () => openDialog(null);
  const addParts = useStore((s) => s.addParts);
  const lumber = project.stock.filter((s) => s.kind === "lumber");
  const sheets = project.stock.filter((s) => s.kind === "sheet");
  // Buildings want stouter timber than furniture: offered here, and added to the project if used.
  const extra = [customLumber(95, 95), customLumber(45, 170), customLumber(45, 195), customLumber(45, 220)].filter(
    (made) => !lumber.some((s) => s.thickness === made.thickness && s.width === made.width),
  );
  const timber = [...lumber, ...extra];
  const pick = (list: Stock[], id: string) => list.find((s) => s.id === id) ?? list[0] ?? project.stock[0];
  const id = (stockId: string) => pick(lumber, stockId).id;
  const stout = (thickness: number, width: number) => timber.find((s) => s.thickness === thickness && s.width === width)!.id;
  const sheet = (stockId: string) => (sheets.length ? pick(sheets, stockId).id : "");

  const [kind, setKind] = useState<Kind>("table");
  const [table, setTable] = useState({
    length: 1500, width: 700, height: 900, overhang: 30, stretchers: true,
    leg: id("l-45x95"), rail: id("l-45x95"), top: pick(sheets, "s-ply18").id,
  });
  const [box, setBox] = useState({
    length: 600, width: 400, height: 300, corners: "miter" as "butt" | "miter",
    side: pick(sheets, "s-ply18").id, bottom: pick(sheets, "s-ply12").id as string,
  });
  const [cabins, setCabins] = useState<Record<CabinKind, CabinForm>>(() => {
    const common = { studSpacing: 600, stud: id("l-45x95"), rafter: id("l-45x145"), batten: id("l-22x95"), joist: id("l-45x145"), panel: sheet("s-ply18"), benchFrame: "", benchSlat: id("l-22x95") };
    return {
      shed: { ...common, length: 3000, depth: 2400, wallHeight: 2100, roof: "gable", pitch: 27, overhang: 300, door: "front", doorWidth: 900, doorHeight: 1900, rafterSpacing: 600 },
      garage: { ...common, length: 6000, depth: 3600, wallHeight: 2400, roof: "gable", pitch: 22, overhang: 400, door: "end", doorWidth: 2500, doorHeight: 2100, rafterSpacing: 1200, stud: id("l-45x145"), rafter: stout(45, 195), joist: "" },
      sauna: { ...common, length: 2400, depth: 2000, wallHeight: 2100, roof: "lean", pitch: 8, overhang: 200, door: "front", doorWidth: 700, doorHeight: 1900, rafterSpacing: 600, benchFrame: id("l-45x70") },
    };
  });
  const [shelters, setShelters] = useState<Record<ShelterKind, ShelterForm>>(() => {
    const common = { post: stout(95, 95), beam: id("l-45x145"), batten: id("l-22x95") };
    return {
      bikeShed: { ...common, length: 3000, depth: 2000, height: 2000, pitch: 10, overhang: 200, rafterSpacing: 600, rafter: id("l-45x95"), rail: id("l-45x70") },
      carport: { ...common, length: 5400, depth: 3200, height: 2300, pitch: 6, overhang: 300, rafterSpacing: 600, rafter: stout(45, 195), beam: stout(45, 195), rail: "" },
    };
  });
  const [loading, setLoading] = useState<Loading>(DEFAULT_LOADING);
  const [roof, setRoof] = useState<RoofForm>({ kind: "gable", length: 3600, span: 3000, pitch: 27, overhang: 300, rafterSpacing: 600, rafter: id("l-45x145"), batten: id("l-22x95") });

  const byId = (stockId: string) => [...project.stock, ...extra].find((s) => s.id === stockId) ?? project.stock[0];
  const orNone = (stockId: string) => (stockId ? byId(stockId) : null);
  const boxSide = byId(box.side);

  const outcome = (kind: Kind): Outcome => {
    if (kind === "table") {
      const legStock = byId(table.leg);
      const tooSmall =
        table.length - 2 * table.overhang - 2 * legStock.thickness < 50 ||
        table.width - 2 * table.overhang - 2 * legStock.width < 50 ||
        table.height - byId(table.top).thickness < 100;
      if (tooSmall) return { problem: t("Too small for these legs. Increase the size or reduce the overhang.") };
      return {
        build: () =>
          buildTable({
            length: table.length, width: table.width, height: table.height,
            overhang: table.overhang, stretchers: table.stretchers,
            legStock, railStock: byId(table.rail), topStock: byId(table.top),
          }),
      };
    }
    if (kind === "box") {
      if (box.length - 2 * boxSide.thickness < 20 || box.width - 2 * boxSide.thickness < 20) return { problem: t("Too small for this material thickness.") };
      return {
        build: () =>
          buildBox({
            length: box.length, width: box.width, height: box.height, corners: box.corners,
            sideStock: boxSide, bottomStock: box.bottom ? byId(box.bottom) : null,
          }),
      };
    }
    if (kind === "roof") {
      const options = {
        kind: roof.kind, length: roof.length, span: roof.span, height: 0, pitch: roof.pitch, overhang: roof.overhang,
        spacing: roof.rafterSpacing, rafterStock: byId(roof.rafter), battenStock: orNone(roof.batten),
      };
      return { build: () => buildRoof(options), checks: (loads) => checkRoof(options, loads) };
    }
    if (kind === "bikeShed" || kind === "carport") {
      const f = shelters[kind];
      const post = byId(f.post);
      if (f.depth < 2 * post.width + 300 || f.length < 2 * post.thickness + 300) return { problem: t("Too small for these posts.") };
      const options = {
        length: f.length, depth: f.depth, height: f.height, pitch: f.pitch, overhang: f.overhang, spacing: f.rafterSpacing,
        postStock: post, beamStock: byId(f.beam), rafterStock: byId(f.rafter), battenStock: orNone(f.batten), railStock: orNone(f.rail),
      };
      return { build: () => buildShelter(options), checks: (loads) => checkShelter(options, loads) };
    }
    const f = cabins[kind];
    const stud = byId(f.stud);
    const rafter = byId(f.rafter);
    if (f.door) {
      // Room for the studs beside the door, and for the header and top plate over it.
      const wallLength = f.door === "front" ? f.length : f.depth - 2 * stud.width;
      if (f.doorWidth > wallLength - 6 * stud.thickness || f.doorHeight > f.wallHeight - stud.thickness - rafter.width) {
        return { problem: t("The door does not fit in that wall. Make the door smaller or the wall bigger.") };
      }
    }
    const options = {
      kind: f.roof, length: f.length, depth: f.depth, wallHeight: f.wallHeight, pitch: f.pitch, overhang: f.overhang,
      spacing: f.rafterSpacing, studSpacing: f.studSpacing, studStock: stud, rafterStock: rafter, battenStock: orNone(f.batten),
      door: f.door ? { wall: f.door, width: f.doorWidth, height: f.doorHeight } : null,
      floor: f.joist ? { joistStock: byId(f.joist), panelStock: orNone(f.panel) } : null,
      benches: f.benchFrame ? { frameStock: byId(f.benchFrame), slatStock: byId(f.benchSlat) } : null,
    };
    return { build: () => buildCabin(options), checks: (loads) => checkCabin(options, loads) };
  };
  const result = outcome(kind);

  // Each template's picture shows what it would build with its measurements as they stand.
  const all = [...project.stock, ...extra];
  const stockKey = JSON.stringify(all.map((s) => [s.id, s.color, s.thickness, s.width, s.lengths]));
  const forms: Record<Kind, unknown> = { table, box, ...cabins, ...shelters, roof };
  const keys = Object.fromEntries(KINDS.map((option) => [option, `${option}:${JSON.stringify(forms[option])}:${stockKey}`])) as Record<Kind, string>;
  const latest = useRef({ keys, outcome, all });
  latest.current = { keys, outcome, all };
  const [, redraw] = useState(0);
  const allKeys = KINDS.map((option) => keys[option]).join("|");
  useEffect(() => {
    // One at a time, the chosen template first, so the dialog stays responsive while they are drawn.
    let timer: ReturnType<typeof setTimeout>;
    const next = () => {
      const now = latest.current;
      const missing = [kind, ...KINDS].find((option) => templateImage(now.keys[option]) === undefined);
      if (!missing) return;
      const made = now.outcome(missing);
      drawTemplateImage(now.keys[missing], "build" in made ? made.build().parts : null, new Map(now.all.map((s) => [s.id, s.color])));
      redraw((n) => n + 1);
      timer = setTimeout(next, 0);
    };
    timer = setTimeout(next, 40);
    return () => clearTimeout(timer);
  }, [allKeys, kind]);
  // While the measurements do not work, or a new picture is on its way, the last one stays up.
  const shown = useRef<Partial<Record<Kind, string>>>({});
  for (const option of KINDS) {
    const image = templateImage(keys[option]);
    if (image) shown.current[option] = image;
  }

  const create = () => {
    if ("problem" in result) return;
    addParts(result.build(), extra);
    onClose();
  };

  const select = <T extends string>(label: string, value: T, options: [T, string][], onChange: (value: T) => void, title?: string) => (
    <label className="field" title={title}>
      <span className="field-label">{label}</span>
      <span className="field-input">
        <select value={value} onChange={(e) => onChange(e.target.value as T)}>
          {options.map(([option, text]) => (
            <option key={option} value={option}>{text}</option>
          ))}
        </select>
      </span>
    </label>
  );
  const stockSelect = (label: string, value: string, list: Stock[], onChange: (id: string) => void, none?: string) =>
    select(label, value, [...(none ? ([["", none]] as [string, string][]) : []), ...list.map((s): [string, string] => [s.id, stockLabel(s)])], onChange);
  const roofSelect = (value: RoofKind, onChange: (value: RoofKind) => void) =>
    select<RoofKind>(t("Roof"), value, [["gable", t("Pitched, with a ridge")], ["lean", t("Single slope")]], onChange);
  const pitchField = (value: number, onChange: (value: number) => void) => (
    <NumberField label={t("Roof pitch")} value={value} min={3} max={45} unit="°" onChange={onChange} />
  );
  const overhangField = (value: number, onChange: (value: number) => void) => (
    <NumberField label={t("Roof overhang")} value={value} min={0} max={1000} title={t("How far the roof sticks out past the walls")} onChange={onChange} />
  );

  const checks = "checks" in result && result.checks ? result.checks(loading) : null;
  const weak = checks?.filter((check) => check.use > 1) ?? [];
  const modes: Record<Mode, string> = {
    bending: t("bending"),
    shear: t("shear"),
    sag: t("sagging"),
    buckling: t("buckling"),
    crushing: t("crushing at the support"),
    tension: t("pulling apart"),
    fixing: t("its fixings"),
  };
  const loadCheck = checks && (
    <details className="load-check" open={weak.length > 0 || undefined}>
      <summary className={weak.length ? "weak" : ""}>
        <Icon name={weak.length ? "alert" : "check"} />
        {weak.length ? t("Load check: {count} too weak", { count: weak.length }) : t("Load check: strong enough")}
      </summary>
      <div className="grid-2">
        {select(
          t("Snow load on the ground"),
          String(loading.snow),
          SNOW_LOADS.map((snow): [string, string] => [String(snow), `${fmt(snow)} kN/m²`]),
          (snow) => setLoading({ ...loading, snow: Number(snow) }),
          t("Your snow zone: Malmö 1, Gothenburg 1.5, Stockholm 2, more further north. Boverket has the map."),
        )}
        {select<Roofing>(t("Roofing"), loading.roofing, [["light", t("Sheet metal or felt")], ["tiles", t("Roof tiles")]], (roofing) => setLoading({ ...loading, roofing }))}
      </div>
      <ul>
        {checks.map((check) => (
          <li key={check.name} className={check.use > 1 ? "weak" : ""}>
            <span className="load-name">
              {check.name} <span className="load-size">{check.size} · {fmt(Math.round(check.span / 10) / 100)} m</span>
            </span>
            <span className="load-use" title={t("Load as a share of what it can take")}>
              {Math.round(check.use * 100)} % · {modes[check.mode]}
            </span>
            {check.note && <span className="load-note">{check.note}</span>}
            {check.advice && <span className="load-note">{check.advice}</span>}
          </li>
        ))}
      </ul>
      <p className="note">
        {t("A first check to Eurocode 5 for C24 timber. It leaves out wind, bracing, fixings and the foundation, so have anything that needs a permit checked by a structural engineer.")}
      </p>
    </details>
  );

  const names: Record<Kind, string> = {
    table: t("Table"),
    box: t("Box"),
    shed: t("Shed"),
    garage: t("Garage"),
    sauna: t("Sauna"),
    bikeShed: t("Bike shed"),
    carport: t("Carport"),
    roof: t("Roof"),
  };

  const form = () => {
    if (kind === "table") {
      return (
        <>
          <div className="grid-3">
            <NumberField label={t("Length")} value={table.length} min={200} onChange={(length) => setTable({ ...table, length })} />
            <NumberField label={t("Width")} value={table.width} min={200} onChange={(width) => setTable({ ...table, width })} />
            <NumberField label={t("Height")} value={table.height} min={150} onChange={(height) => setTable({ ...table, height })} />
          </div>
          <NumberField label={t("Top overhang")} value={table.overhang} min={0} title={t("How far the top sticks out past the legs")} onChange={(overhang) => setTable({ ...table, overhang })} />
          {stockSelect(t("Legs"), table.leg, lumber, (leg) => setTable({ ...table, leg }))}
          {stockSelect(t("Aprons"), table.rail, lumber, (rail) => setTable({ ...table, rail }))}
          {stockSelect(t("Top"), table.top, sheets.length ? sheets : project.stock, (top) => setTable({ ...table, top }))}
          <label className="check">
            <input type="checkbox" checked={table.stretchers} onChange={(e) => setTable({ ...table, stretchers: e.target.checked })} />
            {t("Lower stretchers between the legs")}
          </label>
        </>
      );
    }
    if (kind === "box") {
      return (
        <>
          <div className="grid-3">
            <NumberField label={t("Length")} value={box.length} min={50} onChange={(length) => setBox({ ...box, length })} />
            <NumberField label={t("Width")} value={box.width} min={50} onChange={(width) => setBox({ ...box, width })} />
            <NumberField
              label={t("Height")}
              value={boxSide.kind === "lumber" ? boxSide.width : box.height}
              min={20}
              disabled={boxSide.kind === "lumber"}
              title={boxSide.kind === "lumber" ? t("One board high: set by the board width") : undefined}
              onChange={(height) => setBox({ ...box, height })}
            />
          </div>
          {stockSelect(t("Sides"), box.side, project.stock, (side) => setBox({ ...box, side }))}
          {stockSelect(t("Bottom"), box.bottom, sheets, (bottom) => setBox({ ...box, bottom }), t("No bottom"))}
          {select(t("Corners"), box.corners, [["miter", t("45° mitred")], ["butt", t("Butt joints")]], (corners) => setBox({ ...box, corners }))}
        </>
      );
    }
    if (kind === "roof") {
      const set = (change: Partial<RoofForm>) => setRoof({ ...roof, ...change });
      return (
        <>
          <p className="note">{t("Rafters and battens to set on walls of your own.")}</p>
          <div className="grid-3">
            {roofSelect(roof.kind, (next) => set({ kind: next }))}
            <NumberField label={t("Length")} value={roof.length} min={600} onChange={(length) => set({ length })} />
            <NumberField label={t("Wall to wall")} value={roof.span} min={600} title={t("Outside to outside of the walls the roof sits on")} onChange={(span) => set({ span })} />
          </div>
          <div className="grid-3">
            {pitchField(roof.pitch, (pitch) => set({ pitch }))}
            {overhangField(roof.overhang, (overhang) => set({ overhang }))}
            <NumberField label={t("Rafter spacing")} value={roof.rafterSpacing} min={300} max={1200} onChange={(rafterSpacing) => set({ rafterSpacing })} />
          </div>
          <div className="grid-2">
            {stockSelect(t("Rafters"), roof.rafter, timber, (rafter) => set({ rafter }))}
            {stockSelect(t("Battens"), roof.batten, lumber, (batten) => set({ batten }), t("No battens"))}
          </div>
        </>
      );
    }
    if (kind === "bikeShed" || kind === "carport") {
      const f = shelters[kind];
      const set = (change: Partial<ShelterForm>) => setShelters({ ...shelters, [kind]: { ...f, ...change } });
      return (
        <>
          <p className="note">
            {kind === "bikeShed" ? t("Posts and beams under a roof that slopes to the back, open at the front.") : t("Two rows of posts under a sloping roof. Drive in from either end.")}
          </p>
          <div className="grid-3">
            <NumberField label={t("Length")} value={f.length} min={600} onChange={(length) => set({ length })} />
            <NumberField label={t("Depth")} value={f.depth} min={600} onChange={(depth) => set({ depth })} />
            <NumberField label={t("Height")} value={f.height} min={600} title={t("Up to the top of the beam on the low side")} onChange={(height) => set({ height })} />
          </div>
          <div className="grid-3">
            {pitchField(f.pitch, (pitch) => set({ pitch }))}
            {overhangField(f.overhang, (overhang) => set({ overhang }))}
            <NumberField label={t("Rafter spacing")} value={f.rafterSpacing} min={300} max={1200} onChange={(rafterSpacing) => set({ rafterSpacing })} />
          </div>
          <div className="grid-2">
            {stockSelect(t("Posts"), f.post, timber, (post) => set({ post }))}
            {stockSelect(t("Beams"), f.beam, timber, (beam) => set({ beam }))}
            {stockSelect(t("Rafters"), f.rafter, timber, (rafter) => set({ rafter }))}
            {stockSelect(t("Battens"), f.batten, lumber, (batten) => set({ batten }), t("No battens"))}
          </div>
          {stockSelect(t("Rails for cladding"), f.rail, lumber, (rail) => set({ rail }), t("None: open all round"))}
        </>
      );
    }
    const f = cabins[kind];
    const set = (change: Partial<CabinForm>) => setCabins({ ...cabins, [kind]: { ...f, ...change } });
    return (
      <>
        <p className="note">{t("The timber frame: walls, roof and floor, ready to clad.")}</p>
        <div className="grid-3">
          <NumberField label={t("Length")} value={f.length} min={1200} onChange={(length) => set({ length })} />
          <NumberField label={t("Depth")} value={f.depth} min={1200} onChange={(depth) => set({ depth })} />
          <NumberField label={t("Wall height")} value={f.wallHeight} min={1500} title={t("With a single slope: the low wall at the back")} onChange={(wallHeight) => set({ wallHeight })} />
        </div>
        <div className="grid-3">
          {roofSelect(f.roof, (next) => set({ roof: next, pitch: next === "lean" ? Math.min(f.pitch, 15) : f.pitch }))}
          {pitchField(f.pitch, (pitch) => set({ pitch }))}
          {overhangField(f.overhang, (overhang) => set({ overhang }))}
        </div>
        <div className="grid-3">
          {select(t("Door"), f.door, [["front", t("In the long side")], ["end", t("In the end")], ["", t("No door")]], (door) => set({ door }))}
          <NumberField label={t("Door width")} value={f.doorWidth} min={400} disabled={!f.door} onChange={(doorWidth) => set({ doorWidth })} />
          <NumberField label={t("Door height")} value={f.doorHeight} min={600} disabled={!f.door} onChange={(doorHeight) => set({ doorHeight })} />
        </div>
        <div className="grid-2">
          <NumberField label={t("Stud spacing")} value={f.studSpacing} min={300} max={1200} onChange={(studSpacing) => set({ studSpacing })} />
          <NumberField label={t("Rafter spacing")} value={f.rafterSpacing} min={300} max={1200} onChange={(rafterSpacing) => set({ rafterSpacing })} />
          {stockSelect(t("Studs"), f.stud, timber, (stud) => set({ stud }))}
          {stockSelect(t("Rafters"), f.rafter, timber, (rafter) => set({ rafter }))}
          {stockSelect(t("Battens"), f.batten, lumber, (batten) => set({ batten }), t("No battens"))}
          {stockSelect(t("Floor joists"), f.joist, timber, (joist) => set({ joist }), t("No floor: on a slab"))}
          {f.joist && stockSelect(t("Floor panels"), f.panel, sheets, (panel) => set({ panel }), t("No panels"))}
          {stockSelect(t("Benches"), f.benchFrame, lumber, (benchFrame) => set({ benchFrame }), t("No benches"))}
          {f.benchFrame && stockSelect(t("Bench slats"), f.benchSlat, lumber, (benchSlat) => set({ benchSlat }))}
        </div>
      </>
    );
  };

  return (
    <Modal title={t("Start from a template")} onClose={onClose}>
      <div className="template-picker" role="tablist">
        {KINDS.map((option) => (
          <button key={option} role="tab" aria-selected={kind === option} className={kind === option ? "on" : ""} onClick={() => setKind(option)}>
            <span className="template-pic">{shown.current[option] && <img src={shown.current[option]} alt="" />}</span>
            {names[option]}
          </button>
        ))}
      </div>

      <div className="form">
        {form()}
        {"problem" in result && <p className="note danger">{result.problem}</p>}
        {loadCheck}
      </div>

      <footer className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn primary" disabled={"problem" in result} onClick={create}>
          {t("Add to project")}
        </button>
      </footer>
    </Modal>
  );
}
