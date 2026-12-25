import { useState } from "react";
import type { Stock } from "../types";
import { t } from "../i18n";
import { stockLabel } from "../lib/stock";
import { buildBox, buildTable } from "../lib/templates";
import { useProject, useStore } from "../store";
import { Modal, NumberField } from "./ui";

type Kind = "table" | "box";

export function TemplateDialog() {
  const project = useProject();
  const openDialog = useStore((s) => s.openDialog);
  const onClose = () => openDialog(null);
  const addParts = useStore((s) => s.addParts);
  const lumber = project.stock.filter((s) => s.kind === "lumber");
  const sheets = project.stock.filter((s) => s.kind === "sheet");
  const pick = (list: Stock[], id: string) => list.find((s) => s.id === id) ?? list[0] ?? project.stock[0];

  const [kind, setKind] = useState<Kind>("table");
  const [table, setTable] = useState({
    length: 1500, width: 700, height: 900, overhang: 30, stretchers: true,
    leg: pick(lumber, "l-45x95").id, rail: pick(lumber, "l-45x95").id, top: pick(sheets, "s-ply18").id,
  });
  const [box, setBox] = useState({
    length: 600, width: 400, height: 300, corners: "miter" as "butt" | "miter",
    side: pick(sheets, "s-ply18").id, bottom: pick(sheets, "s-ply12").id as string,
  });

  const byId = (id: string) => project.stock.find((s) => s.id === id) ?? project.stock[0];
  const boxSide = byId(box.side);
  const legStock = byId(table.leg);
  const tableTooSmall =
    table.length - 2 * table.overhang - 2 * legStock.thickness < 50 ||
    table.width - 2 * table.overhang - 2 * legStock.width < 50 ||
    table.height - byId(table.top).thickness < 100;
  const boxTooSmall = box.length - 2 * boxSide.thickness < 20 || box.width - 2 * boxSide.thickness < 20;

  const create = () => {
    if (kind === "table") {
      addParts(
        buildTable({
          length: table.length, width: table.width, height: table.height,
          overhang: table.overhang, stretchers: table.stretchers,
          legStock, railStock: byId(table.rail), topStock: byId(table.top),
        }),
      );
    } else {
      addParts(
        buildBox({
          length: box.length, width: box.width, height: box.height, corners: box.corners,
          sideStock: boxSide, bottomStock: box.bottom ? byId(box.bottom) : null,
        }),
      );
    }
    onClose();
  };

  const stockSelect = (label: string, value: string, list: Stock[], onChange: (id: string) => void, none?: string) => (
    <label className="field">
      <span className="field-label">{label}</span>
      <span className="field-input">
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          {none && <option value="">{none}</option>}
          {list.map((s) => (
            <option key={s.id} value={s.id}>{stockLabel(s)}</option>
          ))}
        </select>
      </span>
    </label>
  );

  return (
    <Modal title={t("Start from a template")} onClose={onClose}>
      <div className="segmented wide" role="tablist">
        <button role="tab" aria-selected={kind === "table"} className={kind === "table" ? "on" : ""} onClick={() => setKind("table")}>
          {t("Table or workbench")}
        </button>
        <button role="tab" aria-selected={kind === "box"} className={kind === "box" ? "on" : ""} onClick={() => setKind("box")}>
          {t("Box or planter")}
        </button>
      </div>

      {kind === "table" ? (
        <div className="form">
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
          {tableTooSmall && <p className="note danger">{t("Too small for these legs. Increase the size or reduce the overhang.")}</p>}
        </div>
      ) : (
        <div className="form">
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
          <label className="field">
            <span className="field-label">{t("Corners")}</span>
            <span className="field-input">
              <select value={box.corners} onChange={(e) => setBox({ ...box, corners: e.target.value as "butt" | "miter" })}>
                <option value="miter">{t("45° mitred")}</option>
                <option value="butt">{t("Butt joints")}</option>
              </select>
            </span>
          </label>
          {boxTooSmall && <p className="note danger">{t("Too small for this material thickness.")}</p>}
        </div>
      )}

      <footer className="modal-foot">
        <button className="btn" onClick={onClose}>{t("Cancel")}</button>
        <button className="btn primary" disabled={kind === "table" ? tableTooSmall : boxTooSmall} onClick={create}>
          {t("Add to project")}
        </button>
      </footer>
    </Modal>
  );
}
