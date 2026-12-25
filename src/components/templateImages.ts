import type { Part } from "../types";
import { openModelScene } from "./modelScene";
import { WOOD_EDGE } from "./stepImages";

const WIDTH = 216;
const HEIGHT = 144;
/** Pictures kept, so a template is drawn once however often the dialog is opened. */
const KEEP = 48;

const drawn = new Map<string, string>();

/** The picture kept under `key`, if that template has been drawn; "" when it could not be. */
export function templateImage(key: string): string | undefined {
  return drawn.get(key);
}

/**
 * Draws what a template builds as a small picture and keeps it under `key`: a PNG
 * data URL, or "" when there is nothing to draw (no parts, or no WebGL).
 */
export function drawTemplateImage(key: string, parts: Part[] | null, colors: Map<string, string>): void {
  const scene = parts && openModelScene(parts, colors, WIDTH, HEIGHT, { pixelRatio: 2, margin: 1.06 });
  let image = "";
  if (scene) {
    // Thin edges: a frame of a hundred studs should read as a shape, not as hatching.
    for (const model of scene.models) {
      model.edgeMaterial.color.set(WOOD_EDGE);
      model.edgeMaterial.opacity = 0.4;
    }
    scene.render();
    image = scene.canvas.toDataURL("image/png");
    scene.dispose();
  }
  drawn.set(key, image);
  for (const old of drawn.keys()) {
    if (drawn.size <= KEEP) break;
    drawn.delete(old);
  }
}
