import { flushSync } from "react-dom";
import type { Project } from "../types";
import { t } from "../i18n";
import { exportable, shareUrl } from "./share";

/** Actions that reach outside the app state: the clipboard, downloads, the printer. */

/**
 * Make a change that rewrites a lot of text at once (switching language) with a short
 * cross-fade, so labels of a new width ease in instead of jumping. Where the browser
 * cannot do that, or the user asked for less motion, the change is simply made.
 */
export function crossFade(change: () => void): void {
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (still || !("startViewTransition" in document)) return change();
  document.startViewTransition(() => flushSync(change));
}

export async function copyText(text: string | Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      // Handing Safari the pending text keeps the copy inside the tap that asked for it.
      const blob = Promise.resolve(text).then((value) => new Blob([value], { type: "text/plain" }));
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    } else {
      await navigator.clipboard.writeText(await text);
    }
    return true;
  } catch {
    return false;
  }
}

export async function copyShareLink(project: Project, notify: (message: string) => void): Promise<void> {
  const url = shareUrl(project);
  if (await copyText(url)) notify(t("Share link copied"));
  else window.prompt(t("Copy this link"), await url);
}

export function downloadProject(project: Project): void {
  const blob = new Blob([JSON.stringify(exportable(project), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${project.name.replace(/[^\w\- ]+/g, "").trim() || t("project")}.woody.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}
