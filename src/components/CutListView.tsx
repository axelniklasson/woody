import { useMemo, type CSSProperties } from "react";
import type { Project } from "../types";
import { buildCutList, describeCut, type CutGroup, type StockSection } from "../lib/cutlist";
import { t } from "../i18n";
import { finishNote } from "../lib/stock";
import { useLang, useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

export function CutListView() {
  const project = useProject();
  const lang = useLang();
  const list = useMemo(() => buildCutList(project), [project, lang]);
  const setView = useStore((s) => s.setView);

  if (list.totalParts === 0) {
    return (
      <div className="cutlist" data-tour="page">
        <div className="cutlist-empty">
          <strong>{t("No parts to cut yet")}</strong>
          <span>{t("Add boards in the design view and the cut list builds itself.")}</span>
          <button className="btn primary" onClick={() => setView("design")}>{t("Go to design")}</button>
        </div>
      </div>
    );
  }

  const percent = Math.round((list.doneParts / list.totalParts) * 100);

  return (
    <div className="cutlist" data-tour="page">
      <header className="cutlist-head">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">
            {list.totalParts === 1
              ? t("1 part · {kerf} mm kerf · all sizes in mm", { kerf: fmt(project.kerf) })
              : t("{n} parts · {kerf} mm kerf · all sizes in mm", { n: list.totalParts, kerf: fmt(project.kerf) })}
          </p>
        </div>
        <button className="btn no-print" onClick={() => window.print()}>
          <Icon name="print" />
          {t("Print")}
        </button>
      </header>

      <div className="progress no-print" role="progressbar" aria-valuemin={0} aria-valuemax={list.totalParts} aria-valuenow={list.doneParts} aria-label={t("Parts cut")}>
        <div className="progress-bar" style={{ width: `${percent}%` }} />
        <span>
          {t("{done} of {total} cut", { done: list.doneParts, total: list.totalParts })}
        </span>
      </div>

      <section className="card">
        <h2>{t("Shopping list")}</h2>
        <div className="table-scroll">
        <table className="table shopping">
          <thead>
            <tr>
              <th>{t("Material")}</th>
              <th className="num">{t("Buy")}</th>
              <th className="num">{t("Used")}</th>
            </tr>
          </thead>
          <tbody>
            {list.sections.map((s) => (
              <tr key={s.stock.id}>
                <td>
                  <span className="swatch" style={{ background: s.stock.color }} />
                  {s.stock.name}
                  <span className="muted"> {s.stock.kind === "sheet" ? t("{thickness} mm sheet", { thickness: fmt(s.stock.thickness) }) : t("lumber")}{finishNote(s.stock)}</span>
                </td>
                <td className="num">
                  {s.buy.length === 0
                    ? "–"
                    : s.buy
                        .map((b) => (s.stock.kind === "sheet" ? `${b.qty} × ${fmt(s.stock.width)} × ${fmt(b.length)}` : `${b.qty} × ${fmt(b.length)}`))
                        .join(", ")}
                </td>
                <td className="num">{Math.round(s.yield * 100)}%</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
      </section>

      {list.sections.map((section) => (
        <Section key={section.stock.id} section={section} project={project} labels={list.labels} />
      ))}
    </div>
  );
}

function Section({ section, project, labels }: { section: StockSection; project: Project; labels: Map<string, string> }) {
  const { stock } = section;
  const sheet = stock.kind === "sheet";
  // Setting --wood draws the cutting diagrams in the material's own colour.
  return (
    <section className="card" style={{ "--wood": stock.color } as CSSProperties}>
      <h2>
        <span className="swatch" style={{ background: stock.color }} />
        {stock.name}
        <span className="muted"> {sheet ? t("{thickness} mm sheet", { thickness: fmt(stock.thickness) }) : t("{thickness} × {width} lumber", { thickness: fmt(stock.thickness), width: fmt(stock.width) })}{finishNote(stock)}</span>
      </h2>
      {section.problems.map((p) => (
        <p key={p} className="note danger">
          <Icon name="alert" /> {p}
        </p>
      ))}
      <div className="table-scroll">
        <table className="table">
          <thead>
            <tr>
              <th className="tight">{t("Cut")}</th>
              <th className="tight"></th>
              <th>{t("Part")}</th>
              <th className="num">{t("Qty")}</th>
              <th className="num">{t("Length")}</th>
              {sheet && <th className="num">{t("Width")}</th>}
              <th>{t("End cuts")}</th>
            </tr>
          </thead>
          <tbody>
            {section.groups.map((g) => (
              <GroupRow key={g.label} group={g} sheet={sheet} />
            ))}
          </tbody>
        </table>
      </div>

      <h3>{t("Layout")}</h3>
      {section.linear?.boards.map((board, i) => (
        <div className="board" key={i}>
          <div className="board-meta">
            {t("Board {n} · {length}", { n: i + 1, length: fmt(board.stockLength) })}
            <span className="muted"> · {t("{length} left", { length: fmt(board.offcut) })}</span>
          </div>
          <div className="board-bar">
            {board.cuts.map((cut) => (
              <div key={cut.id} className="board-piece" style={{ width: `${(cut.length / board.stockLength) * 100}%`, marginRight: `${(project.kerf / board.stockLength) * 100}%` }}>
                <b>{labels.get(cut.id)}</b>
                <span>{fmt(cut.length)}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
      {section.sheets?.sheets.map((s, i) => {
        const sheetLength = stock.lengths[0] ?? 1;
        return (
          <div className="board" key={i}>
            <div className="board-meta">
              {t("Sheet {n} · {width} × {length}", { n: i + 1, width: fmt(stock.width), length: fmt(sheetLength) })}
              <span className="muted"> · {t("{percent}% used · grain →", { percent: Math.round((s.usedArea / (sheetLength * stock.width)) * 100) })}</span>
            </div>
            <div className="sheet" style={{ aspectRatio: `${sheetLength} / ${stock.width}` }}>
              {s.placements.map((p) => (
                <div
                  key={p.id}
                  className="sheet-piece"
                  style={{
                    left: `${(p.x / sheetLength) * 100}%`,
                    top: `${(p.y / stock.width) * 100}%`,
                    width: `${(p.w / sheetLength) * 100}%`,
                    height: `${(p.h / stock.width) * 100}%`,
                  }}
                >
                  <b>{labels.get(p.id)}</b>
                  <span>
                    {fmt(p.w)} × {fmt(p.h)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}

function describeEnds(group: CutGroup): string {
  const start = describeCut(group.startCut);
  const end = describeCut(group.endCut);
  const square = !group.startCut.miter && !group.startCut.bevel;
  if (start === end) return square ? start : t("{cut}, both ends", { cut: start });
  return `${start} / ${end}`;
}

function GroupRow({ group, sheet }: { group: CutGroup; sheet: boolean }) {
  const toggleDone = useStore((s) => s.toggleDone);
  const names = [...new Set(group.parts.map((p) => p.name))].join(", ");
  const allDone = group.parts.every((p) => p.done);
  const count = group.parts.length;
  return (
    <tr className={allDone ? "done" : ""}>
      <td className="tight">
        <span className="checks" style={{ "--wide": Math.min(count, 4), "--narrow": Math.min(count, 2) } as CSSProperties}>
          {group.parts.map((p, i) => (
            <input
              key={p.id}
              type="checkbox"
              checked={p.done}
              aria-label={t("{name} {n} of {total} cut", { name: p.name, n: i + 1, total: group.parts.length })}
              onChange={(e) => toggleDone([p.id], e.target.checked)}
            />
          ))}
        </span>
      </td>
      <td className="tight">
        <b className="tag">{group.label}</b>
      </td>
      <td className="names">{names}</td>
      <td className="num">{group.parts.length}</td>
      <td className="num strong">{fmt(group.length)}</td>
      {sheet && <td className="num strong">{fmt(group.width)}</td>}
      <td>{describeEnds(group)}</td>
    </tr>
  );
}
