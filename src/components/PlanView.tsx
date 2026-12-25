import { useEffect, useMemo, useRef, useState } from "react";
import type { FastenerId, Project } from "../types";
import { copyText } from "../lib/actions";
import { findOverlaps } from "../lib/collide";
import { buildCutList } from "../lib/cutlist";
import { buildPlan, FASTENER_LABEL, FASTENER_UNIT, HARDWARE_TODO, isPlaceable, planProgress, planText, type Plan, type PlanJoint, type PlanStep } from "../lib/plan";
import { getLang, t } from "../i18n";
import { useLang, useProject, useStore } from "../store";
import { renderStepImages } from "./stepImages";
import { fmt, Icon } from "./ui";

/** Step pictures, redrawn only when the shape of the build changes, not on every tick of a checkbox. */
function useStepImages(project: Project, plan: Plan): Map<string, string> {
  const signature = useMemo(
    () =>
      JSON.stringify([
        project.parts.map((p) => [p.id, p.stockId, p.length, p.width, p.thickness, p.position, p.rotation, p.startCut, p.endCut]),
        project.stock.map((s) => [s.id, s.color]),
        plan.steps.map((s) => s.key),
      ]),
    [project.parts, project.stock, plan],
  );
  const latest = useRef({ project, plan });
  latest.current = { project, plan };
  const [images, setImages] = useState<Map<string, string>>(new Map());
  useEffect(() => {
    const timer = setTimeout(() => setImages(renderStepImages(latest.current.project, latest.current.plan.steps)), 20);
    return () => clearTimeout(timer);
  }, [signature]);
  return images;
}

export function PlanView() {
  const project = useProject();
  const setView = useStore((s) => s.setView);
  const setPlanDone = useStore((s) => s.setPlanDone);
  const addPlanNote = useStore((s) => s.addPlanNote);
  const notify = useStore((s) => s.notify);
  const lang = useLang();
  const cutList = useMemo(() => buildCutList(project), [project, lang]);
  const plan = useMemo(() => buildPlan(project, cutList.labels), [project, cutList]);
  const overlaps = useMemo(() => findOverlaps(project.parts), [project.parts]);
  const images = useStepImages(project, plan);

  if (project.parts.length === 0) {
    return (
      <div className="cutlist plan" data-tour="page">
        <div className="cutlist-empty">
          <strong>{t("Nothing to assemble yet")}</strong>
          <span>{t("Add boards in the design view and the plan works out how they go together.")}</span>
          <button className="btn primary" onClick={() => setView("design")}>{t("Go to design")}</button>
        </div>
      </div>
    );
  }

  const progress = planProgress(project, plan);
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
  const allCut = project.parts.every((p) => p.done);
  const loose = plan.steps.filter((s) => s.loose).length;

  const copy = async () => {
    notify((await copyText(planText(project, plan, cutList.labels))) ? t("Plan copied") : t("Could not copy the plan"));
  };

  return (
    <div className="cutlist plan" data-tour="page">
      <header className="cutlist-head">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">
            {plan.steps.length === 1
              ? t("Assembly plan · 1 step · built from the floor up")
              : t("Assembly plan · {n} steps · built from the floor up", { n: plan.steps.length })}
          </p>
        </div>
        <div className="head-actions no-print">
          <button className="btn" onClick={() => void copy()}>
            <Icon name="copy" />
            {t("Copy plan")}
          </button>
          <button className="btn" onClick={() => window.print()}>
            <Icon name="print" />
            {t("Print")}
          </button>
        </div>
      </header>

      <div className="progress no-print" role="progressbar" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.done} aria-label={t("Steps done")}>
        <div className="progress-bar" style={{ width: `${percent}%` }} />
        <span>
          {t("{done} of {total} done", { done: progress.done, total: progress.total })}
        </span>
      </div>

      {overlaps.size > 0 && (
        <p className="note danger">
          <Icon name="alert" /> {t("{n} parts run into each other. Fix them in the design view, or the plan will miss those joints.", { n: overlaps.size })}
        </p>
      )}
      {loose > 0 && (
        <p className="note danger">
          <Icon name="alert" />{" "}
          {loose === 1
            ? t("1 part touches nothing else, so the plan cannot say how to fix it.")
            : t("{n} parts touch nothing else, so the plan cannot say how to fix them.", { n: loose })}
        </p>
      )}

      <section className="card">
        <h2>{t("Hardware")}</h2>
        {plan.hardware.length === 0 ? (
          <p className="empty">{t("No joints need hardware yet. Parts that touch get screws, brackets or glue here.")}</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("Item")}</th>
                    <th className="num">{t("Needed")}</th>
                  </tr>
                </thead>
                <tbody>
                  {plan.hardware.map((h) => (
                    <tr key={h.key}>
                      <td>{h.name}</td>
                      <td className="num strong">{h.once ? "1" : `${h.qty} ${t("pc")}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="note no-print">
              {t("Worked out from the joints below. Change how a joint is fixed and this list follows. It is on the shopping list too.")}{" "}
              <button className="link-btn" onClick={() => setView("shopping")}>{t("Open shopping")}</button>
            </p>
          </>
        )}
      </section>

      <section className="card">
        <h2>{t("Before you start")}</h2>
        <div className={`todo ${allCut ? "done" : ""}`}>
          <input type="checkbox" checked={allCut} readOnly disabled aria-label={t("All parts cut")} />
          <div className="todo-body">
            <strong>{project.parts.length === 1 ? t("Cut and label the part") : t("Cut and label all {n} parts", { n: project.parts.length })}</strong>
            <span className="muted">
              {t("{done} of {total} ticked off in the cut list. The letters in this plan are the cut list letters.", { done: cutList.doneParts, total: cutList.totalParts })}{" "}
              <button className="link-btn no-print" onClick={() => setView("cutlist")}>{t("Open cut list")}</button>
            </span>
          </div>
        </div>
        {plan.hardware.length > 0 && (
          <label className={`todo ${project.planDone[HARDWARE_TODO] ? "done" : ""}`}>
            <input type="checkbox" checked={!!project.planDone[HARDWARE_TODO]} onChange={(e) => setPlanDone(HARDWARE_TODO, e.target.checked)} />
            <div className="todo-body">
              <strong>{t("Get the hardware together")}</strong>
              <span className="muted">{plan.hardware.map((h) => (h.once ? h.name : `${h.qty} × ${h.name}`)).join(", ")}</span>
            </div>
          </label>
        )}
      </section>

      {plan.steps.length > 0 && (
        <section className="card">
          <h2>{t("Steps")}</h2>
          {plan.steps.map((step) => (
            <Step key={step.key} step={step} project={project} labels={cutList.labels} image={images.get(step.key)} />
          ))}
        </section>
      )}

      <section className="card">
        <h2>{t("Your own steps")}</h2>
        {project.planNotes.length === 0 && <p className="empty">{t("Sanding, oil, paint, moving it into place: add whatever else is on your list.")}</p>}
        {project.planNotes.map((note) => (
          <Note key={note.id} id={note.id} />
        ))}
        <button className="btn no-print" onClick={addPlanNote}>
          <Icon name="plus" />
          {t("Add step")}
        </button>
      </section>
    </div>
  );
}

function Step({ step, project, labels, image }: { step: PlanStep; project: Project; labels: Map<string, string>; image: string | undefined }) {
  const setPlanDone = useStore((s) => s.setPlanDone);
  const select = useStore((s) => s.select);
  const setView = useStore((s) => s.setView);
  const done = !!project.planDone[step.key];
  const { part } = step;
  const title = step.loose ? t("Place {part}", { part: part.name }) : t("Attach {part}", { part: part.name });

  return (
    <article className={`plan-step ${done ? "done" : ""}`}>
      <input type="checkbox" className="step-check" checked={done} aria-label={t("Step {n} done", { n: step.number })} onChange={(e) => setPlanDone(step.key, e.target.checked)} />
      <div className="step-body">
        <h3>
          <span className="step-no">{t("Step {n}", { n: step.number })}</span>
          <b className="tag">{labels.get(part.id)}</b>
          {title}
        </h3>
        <p className="muted step-size">
          {fmt(part.length)} × {fmt(part.width)} × {fmt(part.thickness)} mm
        </p>
        {step.loose && <p className="note danger">{t("It does not touch any other part. Move it against one in the design view.")}</p>}
        {step.joints.map((joint) => (
          <JointRow key={joint.joint.key} joint={joint} labels={labels} />
        ))}
        <button
          className="link-btn no-print"
          onClick={() => {
            select(part.id);
            setView("design");
          }}
        >
          {t("Show in 3D")}
        </button>
      </div>
      <div className="step-pic">{image ? <img src={image} alt={t("{title}, shown in blue on what is built so far", { title })} /> : null}</div>
    </article>
  );
}

/** Stands in the fastener picker for a joint that holds both screws and nails. */
const MIXED = "mixed";

function JointRow({ joint, labels }: { joint: PlanJoint; labels: Map<string, string> }) {
  const setJoint = useStore((s) => s.setJoint);
  const unit = FASTENER_UNIT[joint.fastener];
  const [draft, setDraft] = useState<string | null>(null);

  const commitQty = (text: string) => {
    const n = Math.round(Number(text.trim()));
    if (text.trim() === "" || !Number.isFinite(n) || n < 1 || n > 999 || n === joint.qty) return;
    setJoint(joint.joint.key, { fastener: joint.fastener, ...(n === joint.suggestedQty ? {} : { qty: n }) });
  };
  // Screws and nails put in by hand in the drawing are counted from there, and swap for each other in place.
  const slots = [...joint.placed.screws, ...joint.placed.nails].sort();
  const placed = slots.length > 0;
  // Picking screws or nails here makes every placed one that kind; anything else takes them out.
  const pick = (fastener: FastenerId) => setJoint(joint.joint.key, { fastener, ...(placed && isPlaceable(fastener) ? { [fastener]: slots } : {}) });

  return (
    <div className="plan-joint">
      <p>{joint.text}</p>
      <div className="joint-controls no-print">
        <span className="joint-to">
          {getLang() === "sv" ? (
            <>
              mot <b className="tag">{labels.get(joint.other.id)}</b> {joint.other.name}
            </>
          ) : (
            <>
              to <b className="tag">{labels.get(joint.other.id)}</b> {joint.other.name}
            </>
          )}
        </span>
        <label className="field">
          <span className="field-label">{t("Fixed with")}</span>
          <span className="field-input">
            <select value={joint.mixed ? MIXED : joint.fastener} onChange={(e) => e.target.value !== MIXED && pick(e.target.value as FastenerId)}>
              {joint.mixed && <option value={MIXED}>{t("Screws and nails")}</option>}
              {joint.options.map((id) => (
                <option key={id} value={id}>
                  {t(FASTENER_LABEL[id])}
                </option>
              ))}
            </select>
          </span>
        </label>
        {unit && (
          <label className="field joint-qty">
            <span className="field-label">{t("How many")}</span>
            <span className="field-input">
              <input
                type="text"
                inputMode="numeric"
                value={draft ?? String(joint.qty)}
                aria-label={t("Number of {unit}", { unit: joint.mixed ? t("screws and nails") : t(unit) })}
                disabled={placed}
                title={placed ? t("Counted from the ones placed in the drawing") : undefined}
                onFocus={(e) => e.currentTarget.select()}
                onChange={(e) => {
                  setDraft(e.target.value);
                  commitQty(e.target.value);
                }}
                onBlur={() => setDraft(null)}
                onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
              />
            </span>
          </label>
        )}
        {joint.custom && (
          <button className="link-btn" onClick={() => setJoint(joint.joint.key, null)} title={t("Go back to Woody's suggestion")}>
            {t("Reset")}
          </button>
        )}
      </div>
    </div>
  );
}

function Note({ id }: { id: string }) {
  const note = useProject().planNotes.find((n) => n.id === id);
  const updatePlanNote = useStore((s) => s.updatePlanNote);
  const removePlanNote = useStore((s) => s.removePlanNote);
  if (!note) return null;
  return (
    <div className={`todo own ${note.done ? "done" : ""}`}>
      <input type="checkbox" checked={note.done} aria-label={note.text ? t("{name} done", { name: note.text }) : t("Step done")} onChange={(e) => updatePlanNote(id, { done: e.target.checked })} />
      <span className="field-input grow">
        <input type="text" value={note.text} maxLength={200} placeholder={t("Sand and oil")} aria-label={t("Step")} onChange={(e) => updatePlanNote(id, { text: e.target.value })} />
      </span>
      <button className="icon-btn no-print" onClick={() => removePlanNote(id)} aria-label={note.text ? t("Remove {name}", { name: note.text }) : t("Remove step")} title={t("Remove step")}>
        <Icon name="trash" />
      </button>
    </div>
  );
}
