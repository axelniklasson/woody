import type { Project } from "../types";
import { exportable, shareUrl } from "./share";

/** Actions that reach outside the app state: the clipboard, downloads, the printer. */

export async function copyText(text: string | Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      // Handing Safari the pending text keeps the copy inside the tap that asked for it.
      const blob = Promise.resolve(text).then((t) => new Blob([t], { type: "text/plain" }));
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
  if (await copyText(url)) notify("Share link copied");
  else window.prompt("Copy this link", await url);
}

export function downloadProject(project: Project): void {
  const blob = new Blob([JSON.stringify(exportable(project), null, 2)], { type: "application/json" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `${project.name.replace(/[^\w\- ]+/g, "").trim() || "project"}.woody.json`;
  link.click();
  URL.revokeObjectURL(link.href);
}
