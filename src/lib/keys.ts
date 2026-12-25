/**
 * Shortcuts are stored as strings like "mod+shift+z" or "arrowup": modifiers in
 * the order mod, alt, shift, then one key. "mod" is ⌘ on Apple devices and Ctrl
 * elsewhere.
 */

export const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta", "CapsLock", "OS", "Fn", "Dead", "Process"]);

/** The combo a key event stands for, or null for a bare modifier press. */
export function eventToCombo(e: KeyboardEvent): string | null {
  if (MODIFIER_KEYS.has(e.key)) return null;
  let key: string;
  let shift = e.shiftKey;
  if (/^Key[A-Z]$/.test(e.code)) {
    // Use the physical key so Alt+letter does not turn into a special character.
    key = e.code.slice(3).toLowerCase();
  } else if (/^Digit\d$/.test(e.code) && (!e.shiftKey || e.key === e.code.slice(5))) {
    key = e.code.slice(5);
  } else if (e.key === " ") {
    key = "space";
  } else if (e.key === "Delete") {
    key = "backspace";
  } else if (e.key.length === 1) {
    // A symbol such as "?" already includes the shift that produced it.
    key = e.key.toLowerCase();
    shift = false;
  } else {
    key = e.key.toLowerCase();
  }
  const mod = isMac ? e.metaKey : e.ctrlKey;
  const extraCtrl = isMac && e.ctrlKey;
  return `${mod ? "mod+" : ""}${extraCtrl ? "ctrl+" : ""}${e.altKey ? "alt+" : ""}${shift ? "shift+" : ""}${key}`;
}

const KEY_LABELS: Record<string, string> = {
  arrowup: "↑",
  arrowdown: "↓",
  arrowleft: "←",
  arrowright: "→",
  backspace: "⌫",
  escape: "Esc",
  enter: "↵",
  space: "Space",
  tab: "Tab",
  pageup: "PgUp",
  pagedown: "PgDn",
};

/** Keycap labels for a combo, e.g. ["⌘", "⇧", "Z"]. */
export function comboKeys(combo: string): string[] {
  return combo.split("+").map((part) => {
    if (part === "mod") return isMac ? "⌘" : "Ctrl";
    if (part === "ctrl") return "⌃";
    if (part === "alt") return isMac ? "⌥" : "Alt";
    if (part === "shift") return isMac ? "⇧" : "Shift";
    return KEY_LABELS[part] ?? (part.length === 1 ? part.toUpperCase() : part[0].toUpperCase() + part.slice(1));
  });
}

/** True when the event comes from somewhere the user is typing text. */
export function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.closest) return false;
  if (el.isContentEditable) return true;
  const field = el.closest("input, textarea, select") as HTMLInputElement | null;
  if (!field) return false;
  return !(field instanceof HTMLInputElement && ["checkbox", "radio", "button", "color", "file"].includes(field.type));
}
