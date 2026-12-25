import { useMemo, type CSSProperties } from "react";
import type { Project } from "../types";
import { buildCutList, describeCut, type CutGroup, type StockSection } from "../lib/cutlist";
import { useProject, useStore } from "../store";
import { fmt, Icon } from "./ui";

export function CutListView() {
  const project = useProject();
  const list = useMemo(() => buildCutList(project), [project]);
  const setView = useStore((s) => s.setView);

  if (list.totalParts === 0) {
    return (
      <div className="cutlist" data-tour="page">
        <div className="cutlist-empty">
          <strong>No parts to cut yet</strong>
          <span>Add boards in the design view and the cut list builds itself.</span>
          <button className="btn primary" onClick={() => setView("design")}>Go to design</button>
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
            {list.totalParts} parts · {fmt(project.kerf)} mm kerf · all sizes in mm
          </p>
        </div>
        <button className="btn no-print" onClick={() => window.print()}>
          <Icon name="print" />
          Print
        </button>
      </header>

      <div className="progress no-print" role="progressbar" aria-valuemin={0} aria-valuemax={list.totalParts} aria-valuenow={list.doneParts} aria-label="Parts cut">
        <div className="progress-bar" style={{ width: `${percent}%` }} />
        <span>
          {list.doneParts} of {list.totalParts} cut
        </span>
      </div>

      <section className="card">
        <h2>Shopping list</h2>
        <div className="table-scroll">
        <table className="table shopping">
          <thead>
            <tr>
              <th>Material</th>
              <th className="num">Buy</th>
              <th className="num">Used</th>
            </tr>
          </thead>
          <tbody>
            {list.sections.map((s) => (
              <tr key={s.stock.id}>
                <td>
                  <span className="swatch" style={{ background: s.stock.color }} />
                  {s.stock.name}
                  <span className="muted"> {s.stock.kind === "sheet" ? `${fmt(s.stock.thickness)} mm sheet` : "lumber"}</span>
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
  return (
    <section className="card">
      <h2>
        <span className="swatch" style={{ background: stock.color }} />
        {stock.name}
        <span className="muted"> {sheet ? `${fmt(stock.thickness)} mm sheet` : `${fmt(stock.thickness)} × ${fmt(stock.width)} lumber`}</span>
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
              <th className="tight">Cut</th>
              <th className="tight"></th>
              <th>Part</th>
              <th className="num">Qty</th>
              <th className="num">Length</th>
              {sheet && <th className="num">Width</th>}
              <th>End cuts</th>
            </tr>
          </thead>
          <tbody>
            {section.groups.map((g) => (
              <GroupRow key={g.label} group={g} sheet={sheet} />
            ))}
          </tbody>
        </table>
      </div>

      <h3>Layout</h3>
      {section.linear?.boards.map((board, i) => (
        <div className="board" key={i}>
          <div className="board-meta">
            Board {i + 1} · {fmt(board.stockLength)}
            <span className="muted"> · {fmt(board.offcut)} left</span>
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
              Sheet {i + 1} · {fmt(stock.width)} × {fmt(sheetLength)}
              <span className="muted"> · {Math.round((s.usedArea / (sheetLength * stock.width)) * 100)}% used · grain →</span>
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
  if (start === end) return start === "Square" ? start : `${start}, both ends`;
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
              aria-label={`${p.name} ${i + 1} of ${group.parts.length} cut`}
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
