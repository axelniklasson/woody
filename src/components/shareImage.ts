import type { Project } from "../types";
import { t } from "../i18n";
import { projectBounds } from "../lib/geometry";
import { visibleParts } from "../lib/stock";
import { openModelScene } from "./modelScene";
import { WOOD_EDGE } from "./stepImages";
import { fmt } from "./ui";

/** The picture is laid out at 1080 × 1350 (4:5, which feeds and chats show whole) and drawn at twice that. */
const WIDTH = 1080;
const HEIGHT = 1350;
const SCALE = 2;
const EDGE = 72;
/** Where the model sits in the picture. */
const MODEL = { x: 40, y: 290, width: 1000, height: 800 };

const PAPER = "#f4f5f6";
const INK = "#1f2328";
const MUTED = "#69707a";
const RULE = "#d3d7dc";
const FONT = '"Geist Variable", system-ui, sans-serif';

/**
 * A picture of the project to post or send: the model on graph paper under its name
 * and size, signed "Made with Woody" with the address `site`. Null where it cannot be drawn.
 */
export async function renderShareImage(project: Project, site: string): Promise<Blob | null> {
  // Parts in hidden layers stay out of the picture, unless that would leave it empty.
  const shown = visibleParts(project);
  const parts = shown.length > 0 ? shown : project.parts;
  const bounds = projectBounds(parts);
  if (!bounds) return null;

  const canvas = document.createElement("canvas");
  canvas.width = WIDTH * SCALE;
  canvas.height = HEIGHT * SCALE;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  // Text drawn before the typeface has arrived would come out in the fallback font.
  await Promise.all(["400", "600"].map((weight) => document.fonts.load(`${weight} 32px "Geist Variable"`))).catch(() => undefined);
  ctx.scale(SCALE, SCALE);

  // Graph paper.
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, WIDTH, HEIGHT);
  ctx.strokeStyle = "rgba(31, 35, 40, 0.05)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let x = 0.5; x < WIDTH; x += 54) {
    ctx.moveTo(x, 0);
    ctx.lineTo(x, HEIGHT);
  }
  for (let y = 0.5; y < HEIGHT; y += 54) {
    ctx.moveTo(0, y);
    ctx.lineTo(WIDTH, y);
  }
  ctx.stroke();

  // Name and size.
  ctx.textBaseline = "alphabetic";
  ctx.fillStyle = INK;
  let size = 76;
  const name = project.name.trim() || t("Untitled project");
  for (; size > 44; size -= 4) {
    ctx.font = `600 ${size}px ${FONT}`;
    if (ctx.measureText(name).width <= WIDTH - EDGE * 2) break;
  }
  ctx.font = `600 ${size}px ${FONT}`;
  ctx.fillText(clip(ctx, name, WIDTH - EDGE * 2), EDGE, 168);
  const [dx, dy, dz] = [0, 1, 2].map((i) => Math.round(bounds.max[i] - bounds.min[i]));
  const count = parts.length === 1 ? t("1 part") : t("{n} parts", { n: parts.length });
  ctx.font = `400 32px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.fillText(`${count}  ·  ${fmt(dx)} × ${fmt(dz)} × ${fmt(dy)} mm`, EDGE, 226);

  // The model, standing on a soft shadow.
  const colors = new Map(project.stock.map((s) => [s.id, s.color]));
  const scene = openModelScene(parts, colors, MODEL.width, MODEL.height, { pixelRatio: SCALE, margin: 1.08 });
  if (!scene) return null;
  for (const model of scene.models) {
    model.edgeMaterial.color.set(WOOD_EDGE);
    model.edgeMaterial.opacity = 0.6;
  }
  scene.render();
  const floor = bounds.min[1];
  const footprint = [
    [bounds.min[0], bounds.min[2]],
    [bounds.max[0], bounds.min[2]],
    [bounds.max[0], bounds.max[2]],
    [bounds.min[0], bounds.max[2]],
  ].map(([x, z]) => scene.locate([x, floor, z]));
  // Only the shadow of the footprint is wanted: draw the shape itself above the picture and let its shadow fall in place.
  const away = HEIGHT + 200;
  ctx.save();
  ctx.shadowColor = "rgba(31, 35, 40, 0.26)";
  ctx.shadowBlur = 44 * SCALE;
  ctx.shadowOffsetY = away * SCALE;
  ctx.fillStyle = "#000";
  ctx.beginPath();
  footprint.forEach(([x, y], i) => ctx[i === 0 ? "moveTo" : "lineTo"](MODEL.x + x, MODEL.y + y - away));
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  ctx.drawImage(scene.canvas, MODEL.x, MODEL.y, MODEL.width, MODEL.height);
  scene.dispose();

  // The sign: the mark, "Made with Woody" and where to find it.
  const base = HEIGHT - 150;
  ctx.strokeStyle = RULE;
  ctx.beginPath();
  ctx.moveTo(EDGE, base + 0.5);
  ctx.lineTo(WIDTH - EDGE, base + 0.5);
  ctx.stroke();
  drawMark(ctx, EDGE, base + 42, 64);
  ctx.fillStyle = INK;
  ctx.font = `600 32px ${FONT}`;
  ctx.textBaseline = "middle";
  ctx.fillText(t("Made with Woody"), EDGE + 84, base + 75);
  ctx.font = `400 28px ${FONT}`;
  ctx.fillStyle = MUTED;
  ctx.textAlign = "right";
  ctx.fillText(clip(ctx, site, 520), WIDTH - EDGE, base + 75);

  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}

/** Shorten text with an ellipsis until it fits. */
function clip(ctx: CanvasRenderingContext2D, text: string, width: number): string {
  if (ctx.measureText(text).width <= width) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(`${cut}…`).width > width) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** Woody's mark: a plank on a dark rounded square, as in the top bar. */
function drawMark(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 32, size / 32);
  ctx.fillStyle = INK;
  ctx.beginPath();
  ctx.roundRect(0, 0, 32, 32, 7);
  ctx.fill();
  const faces: [string, string][] = [
    ["M6 20 20 12l6 3-14 8z", "#d9a05b"],
    ["M6 20v3l6 3v-3z", "#a8743a"],
    ["M12 23v3l14-8v-3z", "#c08a4a"],
  ];
  for (const [path, color] of faces) {
    ctx.fillStyle = color;
    ctx.fill(new Path2D(path));
  }
  ctx.restore();
}
