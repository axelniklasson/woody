import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { getLang, t, tk } from "../i18n";
import { comboKeys, isTyping } from "../lib/keys";
import { useStore, type State } from "../store";
import { Icon, useMediaQuery } from "./ui";

interface Snapshot {
  parts: number;
  selectedId: string | null;
  position: string;
}

interface Step {
  /** Element to light up; without one the card sits in the middle of the screen. */
  target?: string;
  /** English text marked with `tk`; shown through `t`. */
  title: string;
  body(touch: boolean): ReactNode;
  /** Puts the app in the state this step talks about. */
  prepare?(s: State): void;
  /** For hands-on steps: true once the user has done the thing, compared with when the step began. */
  done?(s: State, start: Snapshot): boolean;
  /** Shown on hands-on steps until `done`. Marked with `tk`; shown through `t`. */
  tryIt?: string;
}

const current = (s: State) => s.projects[s.currentId];

function snapshot(s: State): Snapshot {
  const part = current(s).parts.find((p) => p.id === s.selectedId);
  return { parts: current(s).parts.length, selectedId: s.selectedId, position: part ? part.position.join() : "" };
}

function Keys({ combo }: { combo: string }) {
  return (
    <span className="keys">
      {comboKeys(combo).map((k) => (
        <kbd key={k}>{k}</kbd>
      ))}
    </span>
  );
}

const STEPS: Step[] = [
  {
    title: tk("Welcome to Woody"),
    body: () =>
      t("Plan a build from real boards and panels in 3D, then get a cut list and a shopping list. This walk-through takes about a minute, and you try each thing as you go."),
  },
  {
    target: '[data-tour="viewport"]',
    title: tk("Your workshop floor"),
    prepare: (s) => s.setView("design"),
    body: (touch) =>
      touch
        ? t("Drag with one finger to look around. Pinch to zoom, and drag with two fingers to move the view. The grid squares are 100 mm.")
        : t("Drag to look around, scroll to zoom, and right-drag to move the view. The grid squares are 100 mm. The workbench is a sample to play with."),
  },
  {
    target: '[data-tour="add"]',
    title: tk("Add a board"),
    prepare: (s) => {
      s.setView("design");
      s.setTab("parts");
    },
    body: () =>
      getLang() === "sv" ? (
        <>
          Varje del kapas ur en virkesdimension. Välj en och tryck på <b>Lägg till</b> för att lägga en bräda på golvet. Mallar bygger ett helt
          bord eller en hel låda utifrån några få mått.
        </>
      ) : (
        <>
          Every part is cut from a stock size. Pick one and press <b>Add</b> to put a board on the floor. Templates build a whole table or box from
          a few measurements.
        </>
      ),
    tryIt: tk("Press Add to continue"),
    done: (s, start) => current(s).parts.length > start.parts,
  },
  {
    target: '[data-tour="viewport"]',
    title: tk("Select a part"),
    prepare: (s) => {
      s.setView("design");
      s.select(null);
    },
    body: (touch) =>
      touch
        ? t("Tap any part in the 3D view. The selected part turns blue and shows its length, width and thickness.")
        : t("Click any part in the 3D view. The selected part turns blue and shows its length, width and thickness."),
    tryIt: tk("Select a part to continue"),
    done: (s) => s.selectedId !== null,
  },
  {
    target: '[data-tour="viewport"]',
    title: tk("Move it"),
    prepare: (s) => {
      s.setView("design");
      if (!s.selectedId && current(s).parts[0]) s.select(current(s).parts[0].id);
    },
    body: () =>
      getLang() === "sv" ? (
        <>
          Dra nu den markerade delen. Den fäster mot andra delar och hamnar i linje med dem; rosa linjer visar vad den linjerade mot. Med{" "}
          <b>Skjut</b> på (uppe till vänster) rör den sig längs golvet; byt till <b>Lyft</b>, eller håll ned <Keys combo="alt" />, för att
          flytta den upp och ner. <b>Vrid</b> ger ringar att vrida den med. Håll ned <Keys combo="mod" /> medan du drar för att dra ut en
          kopia.
        </>
      ) : (
        <>
          Now drag the selected part. It snaps against other parts and lines up level with them; pink lines show what it lined up with. With{" "}
          <b>Slide</b> on (top left) it moves along the floor; switch to <b>Lift</b>, or hold <Keys combo="alt" />, to move it up and down.{" "}
          <b>Rotate</b> gives you rings to turn it with. Hold <Keys combo="mod" /> while dragging to pull out a copy.
        </>
      ),
    tryIt: tk("Drag the part to continue"),
    done: (s, start) => {
      const now = snapshot(s);
      return now.selectedId === start.selectedId && now.position !== "" && now.position !== start.position;
    },
  },
  {
    target: '[data-tour="inspector"]',
    title: tk("Exact sizes and angled cuts"),
    prepare: (s) => {
      s.setView("design");
      if (!s.selectedId && current(s).parts[0]) s.select(current(s).parts[0].id);
      s.setTab("edit");
    },
    body: () =>
      getLang() === "sv" ? (
        <>
          Skriv in längd, position och rotation här. <b>Ändkap</b> ger en gering eller en fasning i valfri ände av brädan; längden mäts alltid
          till den längsta spetsen.
        </>
      ) : (
        <>
          Type the length, position and rotation here. <b>End cuts</b> put a miter or a bevel on either end of the board; the length always
          measures the longest point.
        </>
      ),
  },
  {
    target: '[data-tour="tab-stock"]',
    title: tk("What you can buy"),
    prepare: (s) => s.setView("design"),
    body: () => t("Stock lists the board and sheet sizes your yard sells, plus the width of your saw blade. Change them to match your shop."),
  },
  {
    target: '[data-tour="page"]',
    title: tk("The cut list"),
    prepare: (s) => s.setView("cutlist"),
    body: () =>
      t("Identical parts are grouped and lettered, then laid out on the boards and sheets to buy, allowing for the blade. Tick parts off as you cut them, or print the page."),
  },
  {
    target: '[data-tour="page"]',
    title: tk("The assembly plan"),
    prepare: (s) => s.setView("plan"),
    body: () =>
      t("Wherever two parts touch, Woody suggests screws, brackets, joist hangers or glue and lists the build step by step, from the floor up. Change how any joint is fixed, and tick steps off as you go."),
  },
  {
    target: '[data-tour="page"]',
    title: tk("Shopping"),
    prepare: (s) => s.setView("shopping"),
    body: () =>
      t("Pick a store and search it for each material in one tap. Paste the product link and price you settle on, and Woody totals the trip and compares stores."),
  },
  {
    target: '[data-tour="commands"]',
    title: tk("Everything in one menu"),
    prepare: (s) => s.setView("design"),
    body: (touch) =>
      touch ? (
        t("This button opens the command menu: search for any action, another project, or this tutorial.")
      ) : getLang() === "sv" ? (
        <>
          Tryck på <Keys combo="mod+k" /> för kommandomenyn: sök efter en åtgärd eller ett projekt. Tryck på <Keys combo="?" /> för att se alla
          kortkommandon och ändra dem.
        </>
      ) : (
        <>
          Press <Keys combo="mod+k" /> for the command menu: search for any action or project. Press <Keys combo="?" /> to see every keyboard
          shortcut and change them.
        </>
      ),
  },
  {
    title: tk("You're set"),
    body: () =>
      t("Projects save in this browser as you work. Use the share link or a project file to move one to another device. You can replay this tutorial from the command menu."),
  },
];

export const TOUR_LENGTH = STEPS.length;

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export function Tour() {
  const stepIndex = useStore((s) => s.tourStep);
  if (stepIndex === null) return null;
  return <TourStep key={stepIndex} index={Math.min(stepIndex, STEPS.length - 1)} />;
}

function TourStep({ index }: { index: number }) {
  const step = STEPS[index];
  const setTourStep = useStore((s) => s.setTourStep);
  const endTour = useStore((s) => s.endTour);
  const touch = useMediaQuery("(pointer: coarse)");
  const card = useRef<HTMLDivElement>(null);
  const start = useRef<Snapshot | null>(null);
  const [box, setBox] = useState<Box | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [achieved, setAchieved] = useState(false);
  const last = index === STEPS.length - 1;

  // Set the stage, then remember how things stood so hands-on steps can tell when the user acted.
  useEffect(() => {
    step.prepare?.(useStore.getState());
    start.current = snapshot(useStore.getState());
  }, [step]);

  useEffect(() => {
    if (!step.done) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const unsubscribe = useStore.subscribe((s) => {
      if (timer || !start.current || s.tourStep !== index || !step.done!(s, start.current)) return;
      setAchieved(true);
      timer = setTimeout(() => useStore.getState().setTourStep(index + 1), 900);
    });
    return () => {
      unsubscribe();
      clearTimeout(timer);
    };
  }, [step, index]);

  // Follow the target as panels resize, tabs switch and the page scrolls.
  useEffect(() => {
    if (!step.target) return;
    let frame = 0;
    const track = () => {
      const el = document.querySelector(step.target!);
      const r = el?.getBoundingClientRect();
      setBox((prev) => {
        if (!r || r.width === 0) return prev;
        const next = { left: r.left, top: r.top, width: r.width, height: r.height };
        return prev && prev.left === next.left && prev.top === next.top && prev.width === next.width && prev.height === next.height ? prev : next;
      });
      frame = requestAnimationFrame(track);
    };
    track();
    return () => cancelAnimationFrame(frame);
  }, [step]);

  useLayoutEffect(() => {
    const el = card.current;
    if (!el) return;
    const gap = 14;
    const edge = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const clampX = (x: number) => Math.max(edge, Math.min(x, vw - w - edge));
    const clampY = (y: number) => Math.max(edge, Math.min(y, vh - h - edge));
    if (!step.target || !box) {
      setPlace({ left: clampX((vw - w) / 2), top: clampY((vh - h) / 2) });
      return;
    }
    const centreX = clampX(box.left + box.width / 2 - w / 2);
    const centreY = clampY(box.top + box.height / 2 - h / 2);
    if (box.top + box.height + gap + h <= vh - edge) setPlace({ left: centreX, top: box.top + box.height + gap });
    else if (box.top - gap - h >= edge) setPlace({ left: centreX, top: box.top - gap - h });
    else if (box.left - gap - w >= edge) setPlace({ left: box.left - gap - w, top: centreY });
    else if (box.left + box.width + gap + w <= vw - edge) setPlace({ left: box.left + box.width + gap, top: centreY });
    // The target fills the screen: tuck the card into its bottom-left corner, out of the middle.
    else setPlace({ left: clampX(box.left + 16), top: vh - h - edge - 8 });
  }, [box, step, achieved]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || isTyping(e.target) || useStore.getState().dialog) return;
      e.stopPropagation();
      endTour();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [endTour]);

  const pad = 6;
  const hole = step.target && box
    ? {
        left: Math.max(2, box.left - pad),
        top: Math.max(2, box.top - pad),
        width: Math.min(window.innerWidth - 4, box.width + pad * 2),
        height: Math.min(window.innerHeight - 4, box.height + pad * 2),
      }
    : null;

  return (
    <div className="tour no-print">
      {hole ? <div className="tour-hole" style={hole} /> : <div className="tour-dim" />}
      <div
        ref={card}
        className="tour-card"
        role="dialog"
        aria-label={t("Tutorial: {title}", { title: t(step.title) })}
        style={place ? { left: place.left, top: place.top } : { visibility: "hidden" }}
      >
        <div className="tour-top">
          <span className="tour-count">{t("{n} of {total}", { n: index + 1, total: STEPS.length })}</span>
          <button className="icon-btn small" onClick={endTour} aria-label={t("Close tutorial")} title={t("Close tutorial")}>
            <Icon name="close" />
          </button>
        </div>
        <h2>{t(step.title)}</h2>
        <p>{step.body(touch)}</p>
        {step.tryIt && <div className={`tour-try ${achieved ? "ok" : ""}`}>{achieved ? t("Nice, that's it") : t(step.tryIt)}</div>}
        <div className="tour-dots" aria-hidden="true">
          {STEPS.map((_, i) => (
            <span key={i} className={i === index ? "on" : i < index ? "past" : ""} />
          ))}
        </div>
        <div className="tour-actions">
          {index === 0 ? (
            <button className="btn" onClick={endTour}>{t("Skip")}</button>
          ) : (
            <button className="btn" onClick={() => setTourStep(index - 1)}>{t("Back")}</button>
          )}
          <button className="btn primary" onClick={() => (last ? endTour() : setTourStep(index + 1))}>
            {index === 0 ? t("Show me around") : last ? t("Start building") : step.tryIt && !achieved ? t("Skip this step") : t("Next")}
          </button>
        </div>
      </div>
    </div>
  );
}
