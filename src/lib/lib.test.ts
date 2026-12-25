import { describe, expect, it } from "vitest";
import type { Part } from "../types";
import { findOverlaps } from "./collide";
import { buildCutList } from "./cutlist";
import { cutDepth, cutsCollide, localVertices, partBounds, projectBounds, rotateAboutWorldAxis } from "./geometry";
import { packLinear, packSheets } from "./pack";
import { decodeProject, encodeProject } from "./share";
import { lineTotal, money, shoppingLines, shoppingText, storeTotal } from "./shopping";
import { snapPosition } from "./snap";
import { defaultStock, emptyProject, makePart, sanitizeProject } from "./stock";
import { cleanProductUrl, defaultSearch, storeById, STORES } from "./stores";
import { buildBox, buildTable } from "./templates";

const stock = defaultStock();
const byId = (id: string) => stock.find((s) => s.id === id)!;
const board = (fields: Partial<Part> = {}) => makePart(byId("l-45x95"), fields);

describe("end cuts", () => {
  it("leaves a square board untouched", () => {
    const v = localVertices(board({ length: 1000 }));
    expect(v.map((p) => p[0])).toEqual([-500, -500, -500, -500, 500, 500, 500, 500]);
  });

  it("a 45° miter sets the short point back by the board width", () => {
    const part = board({ length: 1000, endCut: { miter: 45, bevel: 0 } });
    const xs = localVertices(part).slice(4).map((p) => p[0]);
    // long point on the +z edge keeps the full length
    expect(xs[1]).toBeCloseTo(500);
    expect(xs[2]).toBeCloseTo(500);
    expect(xs[0]).toBeCloseTo(500 - 95);
    expect(xs[3]).toBeCloseTo(500 - 95);
    expect(cutDepth(part.endCut, 95, 45)).toBeCloseTo(95);
  });

  it("a negative bevel keeps the long point on the bottom face", () => {
    const part = board({ length: 1000, startCut: { miter: 0, bevel: -45 } });
    const xs = localVertices(part).slice(0, 4).map((p) => p[0]);
    expect(xs[0]).toBeCloseTo(-500);
    expect(xs[2]).toBeCloseTo(-500 + 45);
  });

  it("flags cuts that cross on a short board", () => {
    const cut = { miter: 45, bevel: 0 };
    expect(cutsCollide(board({ length: 150, startCut: cut, endCut: cut }))).toBe(true);
    expect(cutsCollide(board({ length: 400, startCut: cut, endCut: cut }))).toBe(false);
  });
});

describe("placement", () => {
  it("rotating about a world axis turns the bounding box", () => {
    const part = board({ length: 1000, rotation: rotateAboutWorldAxis([0, 0, 0], 1, 90) });
    const b = partBounds(part);
    expect(b.max[2] - b.min[2]).toBeCloseTo(1000);
    expect(b.max[0] - b.min[0]).toBeCloseTo(95);
  });

  it("snaps a dragged board against its neighbour, then to the grid", () => {
    const fixed = board({ length: 1000, position: [0, 22.5, 0] });
    const moving = board({ length: 1000, position: [3, 22.5, 99] });
    const near = snapPosition(moving, [fixed], [0, 2], 8, 10);
    expect(near.position[2]).toBeCloseTo(95); // faces touch
    expect(near.position[0]).toBeCloseTo(0); // ends line up
    const far = snapPosition({ ...moving, position: [203, 22.5, 512] }, [fixed], [0, 2], 8, 10);
    expect(far.position[2]).toBeCloseTo(507.5); // low edge 464.5 lands on 460
  });

  it("detects boards that cut into each other but not ones that touch", () => {
    const a = board({ id: "a", length: 1000 });
    const touching = board({ id: "b", length: 1000, position: [0, 22.5, 95] });
    const crossing = board({ id: "c", length: 1000, position: [0, 22.5, 50] });
    expect(findOverlaps([a, touching]).size).toBe(0);
    expect([...findOverlaps([a, crossing])].sort()).toEqual(["a", "c"]);
  });
});

describe("templates", () => {
  it("builds a table at the requested size with no overlapping parts", () => {
    const parts = buildTable({
      length: 1500, width: 700, height: 900, overhang: 30, stretchers: true,
      legStock: byId("l-45x95"), railStock: byId("l-45x95"), topStock: byId("s-ply18"),
    });
    expect(parts).toHaveLength(13);
    const b = projectBounds(parts)!;
    expect(b.max[0] - b.min[0]).toBeCloseTo(1500);
    expect(b.max[1]).toBeCloseTo(900);
    expect(b.min[1]).toBeCloseTo(0);
    expect(b.max[2] - b.min[2]).toBeCloseTo(700);
    expect(findOverlaps(parts).size).toBe(0);
  });

  for (const corners of ["butt", "miter"] as const) {
    it(`builds a ${corners} box that closes up cleanly`, () => {
      const parts = buildBox({
        length: 600, width: 400, height: 300, corners,
        sideStock: byId("s-ply18"), bottomStock: byId("s-ply12"),
      });
      const b = projectBounds(parts)!;
      expect(b.max[0] - b.min[0]).toBeCloseTo(600);
      expect(b.max[1] - b.min[1]).toBeCloseTo(300);
      expect(b.max[2] - b.min[2]).toBeCloseTo(400);
      expect(findOverlaps(parts).size).toBe(0);
    });
  }

  it("mitred box sides overlap if a bevel points the wrong way", () => {
    const parts = buildBox({
      length: 600, width: 400, height: 300, corners: "miter",
      sideStock: byId("s-ply18"), bottomStock: null,
    });
    parts[0] = { ...parts[0], startCut: { miter: 0, bevel: 0 } };
    expect(findOverlaps(parts).size).toBeGreaterThan(0);
  });
});

describe("stock layout", () => {
  it("packs boards with a kerf between cuts and picks the shortest board", () => {
    const pieces = [800, 800, 800, 500].map((length, i) => ({ id: String(i), length }));
    const { boards, tooLong } = packLinear(pieces, [2400, 3600], 3);
    expect(tooLong).toEqual([]);
    // 800+3+800+3+800 = 2406 does not fit 2400, so all four go on one 3600
    expect(boards).toHaveLength(1);
    expect(boards[0].stockLength).toBe(3600);
    expect(boards[0].cuts.map((c) => c.offset)).toEqual([0, 803, 1606, 2409]);
  });

  it("uses an exact-length board with no kerf after the last piece", () => {
    const { boards } = packLinear([{ id: "a", length: 1200 }, { id: "b", length: 1197 }], [2400], 3);
    expect(boards).toHaveLength(1);
    expect(boards[0].offcut).toBe(0);
  });

  it("reports pieces longer than any board", () => {
    expect(packLinear([{ id: "a", length: 5000 }], [2400, 3600], 3).tooLong).toEqual(["a"]);
  });

  it("nests panels without overlap and respects grain lock", () => {
    const pieces = [
      { id: "top", length: 1500, width: 700, canRotate: false },
      { id: "a", length: 1000, width: 500, canRotate: false },
      { id: "b", length: 1000, width: 500, canRotate: true },
      { id: "c", length: 600, width: 300, canRotate: true },
    ];
    const { sheets, tooBig } = packSheets(pieces, 2440, 1220, 3);
    expect(tooBig).toEqual([]);
    const all = sheets.flatMap((s, i) => s.placements.map((p) => ({ ...p, sheet: i })));
    expect(all).toHaveLength(4);
    for (const p of all) {
      expect(p.x + p.w).toBeLessThanOrEqual(2440);
      expect(p.y + p.h).toBeLessThanOrEqual(1220);
    }
    expect(all.find((p) => p.id === "top")!.rotated).toBe(false);
    for (const p of all) {
      for (const q of all) {
        if (p === q || p.sheet !== q.sheet) continue;
        const apart = p.x + p.w + 3 <= q.x + 1e-6 || q.x + q.w + 3 <= p.x + 1e-6 ||
          p.y + p.h + 3 <= q.y + 1e-6 || q.y + q.h + 3 <= p.y + 1e-6;
        expect(apart).toBe(true);
      }
    }
  });

  it("rotates a panel that only fits across the sheet when the grain is free", () => {
    const free = packSheets([{ id: "a", length: 1000, width: 2000, canRotate: true }], 2440, 1220, 3);
    expect(free.sheets[0].placements[0].rotated).toBe(true);
    const locked = packSheets([{ id: "a", length: 1000, width: 2000, canRotate: false }], 2440, 1220, 3);
    expect(locked.tooBig).toEqual(["a"]);
  });
});

describe("cut list", () => {
  it("groups identical parts and builds a shopping list", () => {
    const project = emptyProject("Bench");
    project.parts = buildTable({
      length: 1500, width: 700, height: 900, overhang: 30, stretchers: false,
      legStock: byId("l-45x95"), railStock: byId("l-45x95"), topStock: byId("s-ply18"),
    });
    const list = buildCutList(project);
    const lumber = list.sections.find((s) => s.stock.id === "l-45x95")!;
    expect(lumber.groups.map((g) => [g.length, g.parts.length])).toEqual([[1350, 2], [882, 4], [450, 2]]);
    // 2×1350 + 4×882 + 2×450 = 7128 mm of parts
    expect(lumber.buy.reduce((sum, b) => sum + b.qty * b.length, 0)).toBeGreaterThanOrEqual(7128);
    expect(lumber.linear!.boards.flatMap((b) => b.cuts)).toHaveLength(8);
    const sheet = list.sections.find((s) => s.stock.id === "s-ply18")!;
    expect(sheet.buy).toEqual([{ qty: 1, length: 2440 }]);
    expect(list.labels.size).toBe(9);
  });
});

describe("share link", () => {
  it("round-trips a project through the URL payload", async () => {
    const project = emptyProject("Planter");
    project.parts = buildBox({
      length: 600, width: 400, height: 300, corners: "miter",
      sideStock: byId("s-ply18"), bottomStock: byId("s-ply12"),
    });
    const payload = await encodeProject(project);
    expect(payload).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    const back = await decodeProject(payload);
    expect(back!.name).toBe("Planter");
    expect(back!.parts.map(({ id: _id, ...p }) => p)).toEqual(project.parts.map(({ id: _id, ...p }) => p));
    expect(await decodeProject("1.not-valid")).toBeNull();
  });
});

describe("stores and shopping", () => {
  const bench = () => {
    const project = emptyProject("Bench");
    project.parts = buildTable({
      length: 1500, width: 700, height: 900, overhang: 30, stretchers: false,
      legStock: byId("l-45x95"), railStock: byId("l-45x95"), topStock: byId("s-ply18"),
    });
    project.supplies = [{ id: "screws", name: "Träskruv 5x80", qty: 2 }];
    return project;
  };

  it("builds search links for every store", () => {
    const urls = Object.fromEntries(STORES.map((s) => [s.id, s.searchUrl("regel 45x95")]));
    expect(urls).toEqual({
      bauhaus: "https://www.bauhaus.se/catalogsearch/result/?q=regel+45x95",
      byggmax: "https://www.byggmax.se/catalogsearch/result/?q=regel+45x95",
      hornbach: "https://www.hornbach.se/s/regel%2045x95/",
      jula: "https://www.jula.se/search/?query=regel%2045x95",
    });
    expect(defaultSearch(byId("l-45x95"))).toBe("regel 45x95");
    expect(defaultSearch(byId("l-22x95"))).toBe("virke 22x95");
    expect(defaultSearch(byId("s-ply12"))).toBe("Plywood 12 mm");
  });

  it("only accepts product links on the store's own site", () => {
    const byggmax = storeById("byggmax");
    expect(cleanProductUrl(byggmax, "https://www.byggmax.se/regel-45x95-p08145095")).toBe("https://www.byggmax.se/regel-45x95-p08145095");
    expect(cleanProductUrl(byggmax, "www.byggmax.se/regel-45x95-p08145095")).toBe("https://www.byggmax.se/regel-45x95-p08145095");
    expect(cleanProductUrl(byggmax, "https://www.bauhaus.se/regel")).toBeNull();
    expect(cleanProductUrl(byggmax, "https://byggmax.se.evil.example/regel")).toBeNull();
    expect(cleanProductUrl(byggmax, "https://evilbyggmax.se/regel")).toBeNull();
    expect(cleanProductUrl(byggmax, "javascript:alert(1)//byggmax.se")).toBeNull();
  });

  it("prices lumber by the metre, sheets by the sheet and supplies each", () => {
    const project = bench();
    const lines = shoppingLines(project, buildCutList(project));
    expect(lines.map((l) => [l.key, l.unit, l.amount])).toEqual([
      ["stock:l-45x95", "m", 7.8],
      ["stock:s-ply18", "sheet", 1],
      ["supply:screws", "pc", 2],
    ]);
    project.products = {
      "stock:l-45x95": { byggmax: { url: "", price: 30 } },
      "stock:s-ply18": { byggmax: { url: "", price: 499 } },
    };
    expect(lineTotal(lines[0], project.products["stock:l-45x95"].byggmax)).toBe(234);
    expect(storeTotal(project, lines, "byggmax")).toEqual({ total: 733, priced: 2, missing: 1 });
    expect(storeTotal(project, lines, "bauhaus")).toEqual({ total: 0, priced: 0, missing: 3 });
    expect(money(1234.5, "kr")).toBe("1 234.50 kr");
    const text = shoppingText(project, lines, storeById("byggmax"));
    expect(text).toContain("45 × 95: 1 × 4800 mm, 1 × 3000 mm (234 kr)");
    expect(text).toContain("Total at Byggmax: 733 kr (1 not priced)");
  });

  it("drops foreign product links when a project is imported", () => {
    const project = bench();
    const raw = JSON.parse(JSON.stringify(project));
    raw.products = {
      "stock:l-45x95": {
        byggmax: { url: "https://www.byggmax.se/regel-45x95-p08145095", price: 30 },
        bauhaus: { url: "https://phish.example/bauhaus", price: 12 },
        nostore: { url: "https://x.example", price: 1 },
      },
      "stock:gone": { byggmax: { url: "https://www.byggmax.se/x", price: 1 } },
    };
    const back = sanitizeProject(raw)!;
    expect(back.products).toEqual({
      "stock:l-45x95": {
        byggmax: { url: "https://www.byggmax.se/regel-45x95-p08145095", price: 30 },
        bauhaus: { url: "", price: 12 },
      },
    });
    expect(back.supplies).toEqual(project.supplies);
  });
});
