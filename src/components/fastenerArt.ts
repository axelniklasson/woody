import type { Placeable } from "../lib/plan";

/** Width in pixels of the square picture a head is drawn in. */
export const HEAD_TEXTURE_PX = 128;
/** Share of a head picture's width that the head itself fills; around it is its shadow on the wood. */
export const HEAD_FILL = 0.72;
/**
 * No two screws stop at the same angle, so each head is drawn at this many angles and a
 * fastener keeps one of them. The light falls the same way in all of them.
 */
export const HEAD_VARIANTS = 6;

/**
 * A head seen from straight above, as the hardware looks: a yellow-zinc countersunk
 * screw with a star (Torx) recess, pulled in flush, or the steel head of a wire nail
 * with its stamped checker, standing a little proud. `variant` picks the angle it is
 * turned to, from 0 up to `HEAD_VARIANTS`.
 */
export function drawHead(kind: Placeable, variant = 0): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = HEAD_TEXTURE_PX;
  const ctx = canvas.getContext("2d")!;
  const c = HEAD_TEXTURE_PX / 2;
  const r = (HEAD_TEXTURE_PX * HEAD_FILL) / 2;
  const disc = (radius: number, x = c, y = c) => {
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
  };
  const shade = (inner: number, outer: number, stops: [number, string][], x = c, y = c) => {
    const gradient = ctx.createRadialGradient(x, y, inner, x, y, outer);
    for (const [at, color] of stops) gradient.addColorStop(at, color);
    return gradient;
  };
  /** Light from the upper left: a soft shine there and a darker edge opposite. */
  const light = (strength: number) => {
    ctx.save();
    disc(r);
    ctx.clip();
    ctx.fillStyle = shade(0, r * 1.1, [
      [0, `rgba(255, 255, 255, ${strength})`],
      [1, "rgba(255, 255, 255, 0)"],
    ], c - r * 0.42, c - r * 0.42);
    ctx.fillRect(0, 0, HEAD_TEXTURE_PX, HEAD_TEXTURE_PX);
    ctx.fillStyle = shade(r * 0.5, r * 1.5, [
      [0, "rgba(0, 0, 0, 0)"],
      [1, `rgba(0, 0, 0, ${strength * 0.7})`],
    ], c - r * 0.5, c - r * 0.5);
    ctx.fillRect(0, 0, HEAD_TEXTURE_PX, HEAD_TEXTURE_PX);
    ctx.restore();
  };

  if (kind === "screws") {
    // The recess looks the same every sixth of a turn.
    const turn = (variant / HEAD_VARIANTS) * (Math.PI / 3);
    // The countersink: wood pressed dark in a tight ring around a head pulled in flush.
    ctx.fillStyle = shade(r * 0.94, r * 1.2, [
      [0, "rgba(48, 29, 12, 0.7)"],
      [0.5, "rgba(48, 29, 12, 0.28)"],
      [1, "rgba(48, 29, 12, 0)"],
    ]);
    disc(r * 1.2);
    ctx.fill();
    ctx.fillStyle = shade(0, r, [
      [0, "#ecd68c"],
      [0.7, "#d3b458"],
      [1, "#a5822d"],
    ]);
    disc(r);
    ctx.fill();
    light(0.42);
    // The chamfered rim, and the faint ring a turned head has.
    ctx.lineWidth = r * 0.07;
    ctx.strokeStyle = "rgba(96, 72, 18, 0.8)";
    disc(r * 0.965);
    ctx.stroke();
    ctx.lineWidth = r * 0.03;
    ctx.strokeStyle = "rgba(255, 247, 208, 0.5)";
    disc(r * 0.87);
    ctx.stroke();
    // The six-lobed recess the bit goes in: six round lobes around a hub.
    const recess = () => {
      ctx.beginPath();
      ctx.arc(c, c, r * 0.36, 0, Math.PI * 2);
      for (let i = 0; i < 6; i++) {
        const angle = turn + (i * Math.PI) / 3;
        const x = c + Math.cos(angle) * r * 0.37;
        const y = c + Math.sin(angle) * r * 0.37;
        ctx.moveTo(x + r * 0.135, y);
        ctx.arc(x, y, r * 0.135, 0, Math.PI * 2);
      }
    };
    // Its lit lip first, a little down and to the right, then the hole over it.
    ctx.save();
    ctx.translate(r * 0.035, r * 0.035);
    recess();
    ctx.fillStyle = "rgba(255, 244, 200, 0.55)";
    ctx.fill();
    ctx.restore();
    recess();
    ctx.fillStyle = shade(0, r * 0.55, [
      [0, "#120d03"],
      [0.7, "#2c200a"],
      [1, "#46340f"],
    ]);
    ctx.fill();
  } else {
    // The checker looks the same every quarter turn.
    const turn = (variant / HEAD_VARIANTS) * (Math.PI / 2);
    // A nail head stands proud of the wood: its shadow falls down and to the right.
    ctx.fillStyle = shade(r * 0.8, r * 1.16, [
      [0, "rgba(28, 20, 12, 0.62)"],
      [1, "rgba(28, 20, 12, 0)"],
    ], c + r * 0.07, c + r * 0.07);
    disc(r * 1.16, c + r * 0.07, c + r * 0.07);
    ctx.fill();
    ctx.fillStyle = shade(0, r, [
      [0, "#c9ced3"],
      [0.72, "#a2a8af"],
      [1, "#6c727a"],
    ]);
    disc(r);
    ctx.fill();
    // The fine checker stamped into the head, inside a plain rim.
    ctx.save();
    disc(r * 0.8);
    ctx.clip();
    ctx.translate(c, c);
    ctx.rotate(turn);
    const step = r * 0.2;
    ctx.lineWidth = r * 0.04;
    for (const [color, shift] of [
      ["rgba(52, 57, 64, 0.5)", 0],
      ["rgba(255, 255, 255, 0.42)", r * 0.04],
    ] as const) {
      ctx.strokeStyle = color;
      ctx.beginPath();
      for (let k = -5; k <= 5; k++) {
        const at = k * step + shift;
        ctx.moveTo(at, -r);
        ctx.lineTo(at, r);
        ctx.moveTo(-r, at);
        ctx.lineTo(r, at);
      }
      ctx.stroke();
    }
    ctx.restore();
    light(0.5);
    ctx.lineWidth = r * 0.06;
    ctx.strokeStyle = "rgba(58, 63, 70, 0.75)";
    disc(r * 0.97);
    ctx.stroke();
    ctx.lineWidth = r * 0.03;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.4)";
    disc(r * 0.8);
    ctx.stroke();
  }
  return canvas;
}
