import type { Project } from "../types";
import type { PlanStep } from "../lib/plan";
import { openModelScene } from "./modelScene";

const WIDTH = 640;
const HEIGHT = 440;
const NEW_PART = "#3b7be0";
const NEW_EDGE = "#173a7a";
export const WOOD_EDGE = "#4a3f33";

/**
 * One picture per assembly step: what is built so far in wood colours, the
 * part being added in blue, always from the same corner so the build stays
 * put from one step to the next. Returns step key → PNG data URL.
 */
export function renderStepImages(project: Project, steps: PlanStep[]): Map<string, string> {
  const images = new Map<string, string>();
  if (steps.length === 0) return images;
  const colors = new Map(project.stock.map((s) => [s.id, s.color]));
  const scene = openModelScene(project.parts, colors, WIDTH, HEIGHT);
  if (!scene) return images;

  for (const step of steps) {
    const placed = new Set(step.placed);
    for (const model of scene.models) {
      const added = model.id === step.part.id;
      model.group.visible = added || placed.has(model.id);
      model.material.color.set(added ? NEW_PART : model.wood);
      model.edgeMaterial.color.set(added ? NEW_EDGE : WOOD_EDGE);
      model.edgeMaterial.opacity = added ? 1 : 0.55;
    }
    scene.render();
    images.set(step.key, scene.canvas.toDataURL("image/png"));
  }

  scene.dispose();
  return images;
}
