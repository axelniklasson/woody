import type { Vec3 } from "./types";
import { copyShareLink, downloadProject } from "./lib/actions";
import { partBounds, rotateAboutWorldAxis, round } from "./lib/geometry";
import type { State } from "./store";

export type CommandGroup = "Edit" | "Part" | "View" | "Project" | "Help";

export interface Command {
  id: string;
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
const hasSelection = (s: State) => selected(s) !== null;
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

const editing = (s: State) => inDesign(s) && hasSelection(s);

export const COMMANDS: Command[] = [
  { id: "edit.undo", title: "Undo", group: "Edit", key: "mod+z", when: (s) => s.past.length > 0, run: (s) => s.undo() },
  { id: "edit.redo", title: "Redo", group: "Edit", key: "mod+shift+z", when: (s) => s.future.length > 0, run: (s) => s.redo() },

  {
    id: "part.add",
    title: "Add part",
    group: "Part",
    key: "a",
    run: (s) => {
      s.setView("design");
      s.addPart(s.addStockId || project(s).stock[0]?.id);
    },
  },
  {
    id: "part.template",
    title: "Start from a template…",
    group: "Part",
    key: "t",
    run: (s) => {
      s.setView("design");
      s.openDialog("templates");
    },
  },
  { id: "part.duplicate", title: "Duplicate part", group: "Part", key: "mod+d", when: editing, run: (s) => s.duplicatePart(s.selectedId!) },
  { id: "part.delete", title: "Delete part", group: "Part", key: "backspace", when: editing, run: (s) => s.removePart(s.selectedId!) },
  { id: "part.deselect", title: "Deselect", group: "Part", key: "escape", when: hasSelection, run: (s) => s.select(null) },
  { id: "part.next", title: "Select next part", group: "Part", key: "]", when: inDesign, run: step(1) },
  { id: "part.previous", title: "Select previous part", group: "Part", key: "[", when: inDesign, run: step(-1) },
  {
    id: "part.drop",
    title: "Drop to floor",
    group: "Part",
    key: "g",
    when: editing,
    run: (s) => {
      const part = selected(s)!;
      const lowest = partBounds(part).min[1];
      s.updatePart(part.id, { position: [part.position[0], round(part.position[1] - lowest), part.position[2]] });
    },
  },
  { id: "part.turnX", title: "Turn 90° around X", group: "Part", key: "x", when: editing, run: turn(0) },
  { id: "part.turnY", title: "Turn 90° around Y", group: "Part", key: "y", when: editing, run: turn(1) },
  { id: "part.turnZ", title: "Turn 90° around Z", group: "Part", key: "z", when: editing, run: turn(2) },
  { id: "part.nudgeLeft", title: "Nudge along −X", group: "Part", key: "arrowleft", when: editing, run: nudge(0, -1) },
  { id: "part.nudgeRight", title: "Nudge along +X", group: "Part", key: "arrowright", when: editing, run: nudge(0, 1) },
  { id: "part.nudgeBack", title: "Nudge along −Z", group: "Part", key: "arrowup", when: editing, run: nudge(2, -1) },
  { id: "part.nudgeFront", title: "Nudge along +Z", group: "Part", key: "arrowdown", when: editing, run: nudge(2, 1) },
  { id: "part.nudgeUp", title: "Nudge up", group: "Part", key: "alt+arrowup", when: editing, run: nudge(1, 1) },
  { id: "part.nudgeDown", title: "Nudge down", group: "Part", key: "alt+arrowdown", when: editing, run: nudge(1, -1) },

  { id: "view.design", title: "Go to design", group: "View", key: "1", run: (s) => s.setView("design") },
  { id: "view.cutlist", title: "Go to cut list", group: "View", key: "2", run: (s) => s.setView("cutlist") },
  { id: "view.shopping", title: "Go to shopping", group: "View", key: "3", run: (s) => s.setView("shopping") },
  { id: "view.fit", title: "Fit project in view", group: "View", key: "f", when: inDesign, run: (s) => s.requestFit() },
  { id: "view.dims", title: "Show or hide dimensions", group: "View", key: "d", when: inDesign, run: (s) => s.toggleDims() },
  { id: "view.slide", title: "Drag mode: slide along the floor", group: "View", key: "s", when: inDesign, run: (s) => s.setMoveMode("floor") },
  { id: "view.lift", title: "Drag mode: lift up and down", group: "View", key: "l", when: inDesign, run: (s) => s.setMoveMode("height") },
  {
    id: "view.stock",
    title: "Edit stock sizes and kerf",
    group: "View",
    run: (s) => {
      s.setView("design");
      s.setTab("stock");
    },
  },

  { id: "project.open", title: "Projects…", group: "Project", key: "p", run: (s) => s.openDialog("projects") },
  { id: "project.new", title: "New project", group: "Project", run: (s) => s.newProject() },
  { id: "project.share", title: "Copy share link", group: "Project", key: "mod+shift+l", run: (s) => void copyShareLink(project(s), s.notify) },
  { id: "project.export", title: "Export project file", group: "Project", run: (s) => downloadProject(project(s)) },
  { id: "project.import", title: "Import project file…", group: "Project", run: (s) => s.openDialog("projects") },
  {
    id: "project.print",
    title: "Print cut list",
    group: "Project",
    run: (s) => {
      s.setView("cutlist");
      setTimeout(() => window.print(), 150);
    },
  },

  {
    id: "help.commands",
    title: "Command menu",
    group: "Help",
    key: "mod+k",
    everywhere: true,
    run: (s) => s.openDialog(s.dialog === "commands" ? null : "commands"),
  },
  { id: "help.shortcuts", title: "Keyboard shortcuts…", group: "Help", key: "?", run: (s) => s.openDialog("shortcuts") },
  { id: "help.tour", title: "Show the tutorial", group: "Help", run: (s) => s.startTour() },
];

export const GROUP_ORDER: CommandGroup[] = ["Part", "Edit", "View", "Project", "Help"];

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
