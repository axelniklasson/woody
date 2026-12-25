import type { Vec3 } from "./types";
import { t, tk } from "./i18n";
import { copyShareLink, crossFade, downloadProject } from "./lib/actions";
import { partBounds, rotateAboutWorldAxis, round } from "./lib/geometry";
import { visibleParts } from "./lib/stock";
import { selectedIds, type State } from "./store";

export type CommandGroup = "Edit" | "Part" | "View" | "Project" | "Help";

export interface Command {
  id: string;
  /** English text marked with `tk`; pass it to `t` where it is shown. */
  title: string;
  group: CommandGroup;
  /** Default shortcut; the user can change or remove it. */
  key?: string;
  /** Works even while typing in a field or with a dialog open. */
  everywhere?: boolean;
  /** Hidden from the menu and ignored by its shortcut when this is false. */
  when?(s: State): boolean;
  run(s: State): void;
}

const project = (s: State) => s.projects[s.currentId];
const selected = (s: State) => project(s).parts.find((p) => p.id === s.selectedId) ?? null;
const hasSelection = (s: State) => selectedIds(s).length > 0;
const hasOne = (s: State) => selected(s) !== null;
const inDesign = (s: State) => s.view === "design";

function nudge(axis: 0 | 1 | 2, direction: 1 | -1) {
  return (s: State) => {
    const part = selected(s);
    if (!part) return;
    const step = project(s).grid || 10;
    const position = [...part.position] as Vec3;
    position[axis] = round(position[axis] + direction * step);
    s.updatePart(part.id, { position }, { coalesce: `${part.id}:nudge${axis}` });
  };
}

function turn(axis: 0 | 1 | 2) {
  return (s: State) => {
    const part = selected(s);
    if (part) s.updatePart(part.id, { rotation: rotateAboutWorldAxis(part.rotation, axis, 90) });
  };
}

function step(direction: 1 | -1) {
  return (s: State) => {
    const parts = project(s).parts;
    if (parts.length === 0) return;
    const index = parts.findIndex((p) => p.id === s.selectedId);
    const next = index < 0 ? (direction > 0 ? 0 : parts.length - 1) : (index + direction + parts.length) % parts.length;
    s.select(parts[next].id);
  };
}

const editing = (s: State) => inDesign(s) && hasOne(s);

export const COMMANDS: Command[] = [
  { id: "edit.undo", title: tk("Undo"), group: "Edit", key: "mod+z", when: (s) => s.past.length > 0, run: (s) => s.undo() },
  { id: "edit.redo", title: tk("Redo"), group: "Edit", key: "mod+shift+z", when: (s) => s.future.length > 0, run: (s) => s.redo() },

  {
    id: "part.add",
    title: tk("Add part"),
    group: "Part",
    key: "a",
    run: (s) => {
      s.setView("design");
      s.addPart(s.addStockId || project(s).stock[0]?.id);
    },
  },
  {
    id: "part.template",
    title: tk("Start from a template…"),
    group: "Part",
    key: "t",
    run: (s) => {
      s.setView("design");
      s.openDialog("templates");
    },
  },
  { id: "part.duplicate", title: tk("Duplicate part"), group: "Part", key: "mod+d", when: editing, run: (s) => s.duplicatePart(s.selectedId!) },
  {
    id: "part.delete",
    title: tk("Delete selected parts"),
    group: "Part",
    key: "backspace",
    when: (s) => inDesign(s) && hasSelection(s),
    run: (s) => {
      const ids = selectedIds(s);
      s.removeParts(ids);
      if (ids.length > 1) s.notify(t("Deleted {n} parts", { n: ids.length }));
    },
  },
  {
    id: "part.selectAll",
    title: tk("Select all parts"),
    group: "Part",
    key: "mod+a",
    when: (s) => inDesign(s) && project(s).parts.length > 0,
    run: (s) => s.selectMany(visibleParts(project(s)).map((p) => p.id)),
  },
  {
    id: "part.group",
    title: tk("Group selected parts into a layer"),
    group: "Part",
    key: "mod+g",
    when: (s) => inDesign(s) && hasSelection(s),
    run: (s) => {
      s.groupParts(selectedIds(s));
    },
  },
  {
    id: "part.ungroup",
    title: tk("Take selected parts out of their layer"),
    group: "Part",
    key: "mod+shift+g",
    when: (s) => inDesign(s) && selectedIds(s).some((id) => project(s).parts.find((p) => p.id === id)?.layerId),
    run: (s) => s.setLayer(selectedIds(s), null),
  },
  { id: "part.deselect", title: tk("Deselect"), group: "Part", key: "escape", when: hasSelection, run: (s) => s.select(null) },
  { id: "part.next", title: tk("Select next part"), group: "Part", key: "]", when: inDesign, run: step(1) },
  { id: "part.previous", title: tk("Select previous part"), group: "Part", key: "[", when: inDesign, run: step(-1) },
  {
    id: "part.drop",
    title: tk("Drop to floor"),
    group: "Part",
    key: "g",
    when: editing,
    run: (s) => {
      const part = selected(s)!;
      const lowest = partBounds(part).min[1];
      s.updatePart(part.id, { position: [part.position[0], round(part.position[1] - lowest), part.position[2]] });
    },
  },
  { id: "part.turnX", title: tk("Turn 90° around X"), group: "Part", key: "x", when: editing, run: turn(0) },
  { id: "part.turnY", title: tk("Turn 90° around Y"), group: "Part", key: "y", when: editing, run: turn(1) },
  { id: "part.turnZ", title: tk("Turn 90° around Z"), group: "Part", key: "z", when: editing, run: turn(2) },
  { id: "part.nudgeLeft", title: tk("Nudge along −X"), group: "Part", key: "arrowleft", when: editing, run: nudge(0, -1) },
  { id: "part.nudgeRight", title: tk("Nudge along +X"), group: "Part", key: "arrowright", when: editing, run: nudge(0, 1) },
  { id: "part.nudgeBack", title: tk("Nudge along −Z"), group: "Part", key: "arrowup", when: editing, run: nudge(2, -1) },
  { id: "part.nudgeFront", title: tk("Nudge along +Z"), group: "Part", key: "arrowdown", when: editing, run: nudge(2, 1) },
  { id: "part.nudgeUp", title: tk("Nudge up"), group: "Part", key: "alt+arrowup", when: editing, run: nudge(1, 1) },
  { id: "part.nudgeDown", title: tk("Nudge down"), group: "Part", key: "alt+arrowdown", when: editing, run: nudge(1, -1) },

  { id: "view.design", title: tk("Go to design"), group: "View", key: "1", run: (s) => s.setView("design") },
  { id: "view.cutlist", title: tk("Go to cut list"), group: "View", key: "2", run: (s) => s.setView("cutlist") },
  { id: "view.plan", title: tk("Go to assembly plan"), group: "View", key: "3", run: (s) => s.setView("plan") },
  { id: "view.shopping", title: tk("Go to shopping"), group: "View", key: "4", run: (s) => s.setView("shopping") },
  { id: "view.fit", title: tk("Fit project in view"), group: "View", key: "f", when: inDesign, run: (s) => s.requestFit() },
  { id: "view.dims", title: tk("Show or hide dimensions"), group: "View", key: "d", when: inDesign, run: (s) => s.toggleDims() },
  { id: "view.slide", title: tk("Drag mode: slide along the floor"), group: "View", key: "s", when: inDesign, run: (s) => s.setMoveMode("floor") },
  { id: "view.lift", title: tk("Drag mode: lift up and down"), group: "View", key: "l", when: inDesign, run: (s) => s.setMoveMode("height") },
  { id: "view.rotate", title: tk("Drag mode: rotate"), group: "View", key: "r", when: inDesign, run: (s) => s.setMoveMode("rotate") },
  { id: "view.fasten", title: tk("Fasten mode: place screws and nails"), group: "View", key: "n", when: inDesign, run: (s) => s.setMoveMode("fasten") },
  {
    id: "view.stock",
    title: tk("Edit stock sizes and kerf"),
    group: "View",
    run: (s) => {
      s.setView("design");
      s.setTab("stock");
    },
  },

  { id: "project.open", title: tk("Projects…"), group: "Project", key: "p", run: (s) => s.openDialog("projects") },
  { id: "project.new", title: tk("New project"), group: "Project", run: (s) => s.newProject() },
  { id: "project.sharePicture", title: tk("Share a picture and link…"), group: "Project", run: (s) => s.openDialog("share") },
  { id: "project.share", title: tk("Copy share link"), group: "Project", key: "mod+shift+l", run: (s) => void copyShareLink(project(s), s.notify) },
  { id: "project.export", title: tk("Export project file"), group: "Project", run: (s) => downloadProject(project(s)) },
  { id: "project.import", title: tk("Import project file…"), group: "Project", run: (s) => s.openDialog("projects") },
  {
    id: "project.print",
    title: tk("Print cut list"),
    group: "Project",
    run: (s) => {
      s.setView("cutlist");
      setTimeout(() => window.print(), 150);
    },
  },
  {
    id: "project.printPlan",
    title: tk("Print assembly plan"),
    group: "Project",
    run: (s) => {
      s.setView("plan");
      // The step pictures are drawn just after the plan opens.
      setTimeout(() => window.print(), 400);
    },
  },

  {
    id: "help.commands",
    title: tk("Command menu"),
    group: "Help",
    key: "mod+k",
    everywhere: true,
    run: (s) => s.openDialog(s.dialog === "commands" ? null : "commands"),
  },
  { id: "help.shortcuts", title: tk("Keyboard shortcuts…"), group: "Help", key: "?", run: (s) => s.openDialog("shortcuts") },
  { id: "help.tour", title: tk("Show the tutorial"), group: "Help", run: (s) => s.startTour() },
  // Each is named in the language it switches to, so it can be found by someone who cannot read the current one.
  { id: "help.english", title: tk("Switch to English"), group: "Help", when: (s) => s.lang !== "en", run: (s) => crossFade(() => s.setLang("en")) },
  { id: "help.swedish", title: tk("Byt till svenska"), group: "Help", when: (s) => s.lang !== "sv", run: (s) => crossFade(() => s.setLang("sv")) },
];

export const GROUP_ORDER: CommandGroup[] = ["Part", "Edit", "View", "Project", "Help"];

/** Group names as shown; pass the value to `t`. */
export const GROUP_TITLES: Record<CommandGroup, string> = {
  Edit: tk("Edit"),
  Part: tk("Part"),
  View: tk("View"),
  Project: tk("Project"),
  Help: tk("Help"),
};

export function commandById(id: string): Command | undefined {
  return COMMANDS.find((c) => c.id === id);
}

/** The shortcut in force for a command: the user's choice if they made one, else the default. */
export function keyFor(command: Command, keymap: State["keymap"]): string | null {
  return command.id in keymap ? keymap[command.id] : (command.key ?? null);
}

export function commandForCombo(combo: string, keymap: State["keymap"]): Command | undefined {
  return COMMANDS.find((c) => keyFor(c, keymap) === combo);
}
