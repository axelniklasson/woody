import { describe, expect, it } from "vitest";
import type { Part } from "../types";
import { setLang } from "../i18n";
import { findOverlaps } from "./collide";
import { buildCutList } from "./cutlist";
import { findJoints } from "./joints";
import { buildPlan, planProgress, planText } from "./plan";
import { cutDepth, cutsCollide, localVertices, partBounds, projectBounds, rotateAboutOwnAxis, rotateAboutWorldAxis, worldVertices } from "./geometry";
import { packLinear, packSheets } from "./pack";
import { decodeProject, encodeProject } from "./share";
import { lineTotal, money, packsFor, shoppingLines, shoppingText, storeTotal } from "./shopping";
import { snapPosition } from "./snap";
import { customLumber, defaultStock, emptyProject, finishColor, isBuiltInStock, makePart, sanitizeProject, stockLabel, visibleParts } from "./stock";
import { cleanProductUrl, defaultSearch, storeById, STORES } from "./stores";
import { buildBox, buildTable } from "./templates";

// The assertions below are written against the English text.
setLang("en");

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

  it("lines a part up level with one across the room", () => {
    const shelf = board({ length: 600, position: [0, 422.5, 0] }); // top at 445
    const moving = board({ length: 600, position: [2000, 440, 1500] }); // top at 462.5, far away
    const lifted = snapPosition(moving, [shelf], [1], 20, 10);
    expect(lifted.position[1]).toBeCloseTo(422.5); // tops and bottoms level
    expect(lifted.guides).toHaveLength(1);
    expect(lifted.guides[0]).toMatchObject({ axis: 1, from: [2000, lifted.guides[0].at, 1500], to: [0, lifted.guides[0].at, 0] });

    // Sliding: ends flush with a part far off to the side, and centred on it across.
    const slid = snapPosition({ ...moving, position: [6, 440, 1500] }, [shelf], [0, 2], 20, 10);
    expect(slid.position[0]).toBeCloseTo(0);
    expect(slid.guides.map((g) => g.axis)).toEqual([0]);
    const centred = snapPosition(board({ length: 200, position: [4, 440, 1500] }), [shelf], [0], 20, 10);
    expect(centred.position[0]).toBeCloseTo(0); // middles line up, ends do not

    // Out of reach of anything: no guide, the grid takes over.
    const free = snapPosition({ ...moving, position: [2003, 600, 1500] }, [shelf], [1], 20, 10);
    expect(free.guides).toHaveLength(0);
    expect(free.position[1]).toBeCloseTo(602.5); // low edge 577.5 lands on 580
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

describe("assembly plan", () => {
  const bench = () => {
    const project = emptyProject("Bench");
    project.parts = buildTable({
      length: 1500, width: 700, height: 900, overhang: 30, stretchers: true,
      legStock: byId("l-45x95"), railStock: byId("l-45x95"), topStock: byId("s-ply18"),
    });
    return project;
  };
  const planOf = (project: ReturnType<typeof bench>) => buildPlan(project, buildCutList(project).labels);
  const hardware = (project: ReturnType<typeof bench>) => Object.fromEntries(planOf(project).hardware.map((h) => [h.key, h.qty]));

  it("finds every place two parts touch", () => {
    const joints = findJoints(bench().parts);
    // Each leg meets two aprons and two stretchers end-on; the top sits on four legs and four aprons.
    expect(joints.filter((j) => j.kind === "butt")).toHaveLength(20);
    expect(joints.filter((j) => j.kind === "face")).toHaveLength(4);
    const rail = joints.find((j) => j.kind === "face" && j.long > 1000)!;
    expect([Math.round(rail.long), Math.round(rail.short), rail.throughDepth]).toEqual([1350, 45, 18]);
  });

  it("ignores parts that only come close", () => {
    const a = board({ length: 400, position: [0, 22.5, 0] });
    expect(findJoints([a, board({ length: 400, position: [0, 22.5, 95] })])).toHaveLength(1);
    expect(findJoints([a, board({ length: 400, position: [0, 22.5, 97] })])).toHaveLength(0);
  });

  it("builds from the floor up and ends with the top", () => {
    const project = bench();
    const plan = planOf(project);
    expect(plan.steps).toHaveLength(12);
    expect(plan.steps.at(-1)!.part.name).toBe("Top");
    expect(plan.steps.at(-1)!.joints).toHaveLength(8);
    // Every part is either the starting leg or added by exactly one step.
    expect(new Set(plan.steps.map((s) => s.part.id)).size).toBe(12);
    for (const step of plan.steps) {
      expect(step.joints.length).toBeGreaterThan(0);
      for (const joint of step.joints) expect(step.placed).toContain(joint.other.id);
    }
  });

  it("sizes screws to the wood and adds them up", () => {
    // Long rails: straight through a 45 leg. Short rails: the leg is 95 deep there, so angled. Top: 18 ply.
    expect(hardware(bench())).toEqual({ "screw:4x45": 26, "screw:5x70": 16, "screw:5x90": 16 });
  });

  it("swaps a joint to a joist hanger with its anchor screws", () => {
    const project = bench();
    const joint = findJoints(project.parts).find((j) => j.kind === "butt" && j.throughDepth === 45)!;
    project.joints = { [joint.key]: { fastener: "hanger", qty: 2 } };
    expect(hardware(project)).toEqual({ "screw:4x45": 26, "screw:5x70": 16, "screw:5x90": 14, "anchor:5x40": 24, "hanger:45x95": 2 });
    // A fastener that does not suit the joint falls back to the suggestion.
    const top = findJoints(project.parts).find((j) => j.kind === "face")!;
    project.joints = { [top.key]: { fastener: "hanger" } };
    expect(hardware(project)).toEqual({ "screw:4x45": 26, "screw:5x70": 16, "screw:5x90": 16 });
  });

  it("glues mitred corners and buys one bottle", () => {
    const project = emptyProject("Box");
    project.parts = buildBox({ length: 600, width: 400, height: 200, corners: "miter", sideStock: byId("l-22x145"), bottomStock: byId("s-ply12") });
    const plan = planOf(project);
    expect(plan.hardware.find((h) => h.key === "glue")).toMatchObject({ qty: 1, once: true });
    // Screws into the 12 mm edge of the bottom stay thin.
    expect(plan.hardware.filter((h) => h.key.startsWith("screw")).map((h) => h.key)).toEqual(["screw:3.5x50"]);
  });

  it("flags a part that touches nothing", () => {
    const project = bench();
    project.parts.push(board({ name: "Shelf", position: [3000, 22.5, 0] }));
    const last = planOf(project).steps.at(-1)!;
    expect([last.part.name, last.loose, last.joints.length]).toEqual(["Shelf", true, 0]);
  });

  it("tracks progress and writes a checklist", () => {
    const project = bench();
    const plan = planOf(project);
    project.planDone = { [plan.steps[0].key]: true, "part:gone": true };
    project.planNotes = [{ id: "n", text: "Sand and oil", done: true }];
    expect(planProgress(project, plan)).toEqual({ done: 2, total: 14 });
    const text = planText(project, plan, buildCutList(project).labels);
    expect(text).toContain("- 16 × Wood screw 5 × 90");
    expect(text).toContain("[x] 1. Attach A Stretcher, long");
    expect(text).toContain("Same at each of the 4 joints.");
    expect(text).toContain("[x] Sand and oil");
  });

  it("puts the hardware on the shopping list, priced by the pack", () => {
    const project = bench();
    const cutList = buildCutList(project);
    const lines = shoppingLines(project, cutList, buildPlan(project, cutList.labels).hardware);
    const screws = lines.find((l) => l.key === "hw:screw:4x45")!;
    expect([screws.kind, screws.amount, screws.search]).toEqual(["hardware", 26, "träskruv 4x45"]);
    expect(packsFor(screws, { url: "", price: 59, pack: 25 })).toBe(2);
    expect(lineTotal(screws, { url: "", price: 59, pack: 25 })).toBe(118);
    expect(lineTotal(screws, { url: "", price: 2 })).toBe(52);
  });

  it("offers the middle and the corners of a joint as places for a screw or nail", () => {
    const project = bench();
    const top = project.parts.find((p) => p.stockId === "s-ply18")!;
    // The top lies on a long rail: a strip 1350 × 45, so two rows of two and one in the middle.
    const onRail = findJoints(project.parts).find((j) => j.kind === "face" && j.long === 1350)!;
    expect(onRail.through).toBe(top.id);
    expect(onRail.drive).toEqual([0, -1, 0]);
    expect(onRail.spots).toHaveLength(5);
    const [middle, ...corners] = onRail.spots.map((spot) => spot!);
    // Heads sit on the top's upper side, set in from the ends and edges of the strip.
    for (const spot of [middle, ...corners]) expect(spot[1]).toBe(900);
    expect(middle[0]).toBeCloseTo(0, 0);
    expect(corners.map((spot) => Math.round(Math.abs(spot[0]))).sort()).toEqual([664, 664, 664, 664]);
    expect(new Set(corners.map((spot) => Math.round(spot[2]))).size).toBe(2);
  });

  it("keeps to one row of spots where the contact is a narrow strip", () => {
    // The 18 mm edge of a panel standing on a board: no room for two rows.
    const panel = makePart(byId("s-ply18"), { length: 400, width: 300, rotation: [90, 0, 0], position: [0, 45 + 150, 0] });
    const base = board({ length: 400, position: [0, 22.5, 0] });
    const [joint] = findJoints([base, panel]);
    expect(joint.short).toBe(18);
    expect(joint.spots.map((spot) => spot && Math.round(spot[0]))).toEqual([0, -190, 190, null, null]);
    expect(new Set(joint.spots.filter(Boolean).map((spot) => spot![2])).size).toBe(1);
  });

  it("drives from above when two boards are as thick as each other", () => {
    const lower = board({ length: 200, position: [0, 22.5, 0] });
    const upper = board({ length: 200, position: [0, 67.5, 0] });
    for (const parts of [[lower, upper], [upper, lower]]) {
      const [joint] = findJoints(parts);
      expect(joint.through).toBe(upper.id);
      expect(joint.drive).toEqual([0, -1, 0]);
      // The heads end up on top of the upper board.
      expect(joint.spots.every((spot) => spot![1] === 90)).toBe(true);
    }
  });

  it("counts the screws and nails placed on a joint, and sizes nails to the wood", () => {
    const project = bench();
    const onRail = findJoints(project.parts).find((j) => j.kind === "face" && j.long === 1350)!;
    // Six screws were suggested for this joint; three placed ones take their place.
    project.joints = { [onRail.key]: { fastener: "screws", screws: [0, 1, 3] } };
    expect(hardware(project)["screw:4x45"]).toBe(23);
    project.joints = { [onRail.key]: { fastener: "nails", nails: [0, 1, 3] } };
    expect(hardware(project)).toMatchObject({ "screw:4x45": 20, "nail:2x50": 3 });
    const made = planOf(project).steps.flatMap((step) => step.joints).find((j) => j.joint.key === onRail.key)!;
    expect(made.text).toBe("Drive 3 × wire nail 50 × 2 through D Top into A Apron, long. Put them where the drawing shows.");
    // A leg 95 deep is more than a nail holds, so nails placed there count for nothing.
    const deep = findJoints(project.parts).find((j) => j.throughDepth === 95)!;
    project.joints = { [deep.key]: { fastener: "nails", nails: [0] } };
    expect(hardware(project)).toEqual({ "screw:4x45": 26, "screw:5x70": 16, "screw:5x90": 16 });
  });

  it("mixes screws and nails on one joint, each spot keeping its kind", () => {
    const project = bench();
    const onRail = findJoints(project.parts).find((j) => j.kind === "face" && j.long === 1350)!;
    project.joints = { [onRail.key]: { fastener: "screws", screws: [1, 2], nails: [0, 3, 4] } };
    expect(hardware(project)).toMatchObject({ "screw:4x45": 22, "nail:2x50": 3 });
    const made = planOf(project).steps.flatMap((step) => step.joints).find((j) => j.joint.key === onRail.key)!;
    expect([made.mixed, made.qty, made.placed]).toEqual([true, 5, { screws: [1, 2], nails: [0, 3, 4] }]);
    expect(made.text).toBe(
      "Drive 2 × wood screw 4 × 45 and 3 × wire nail 50 × 2 through D Top into A Apron, long. Pre-drill D Top for the screws so it does not split. Put them where the drawing shows.",
    );
    // Where the wood is too thick for a nail, only the screws on that joint count.
    const deep = findJoints(project.parts).find((j) => j.throughDepth === 95)!;
    project.joints = { [deep.key]: { fastener: "screws", screws: [0], nails: [1, 2] } };
    const thick = planOf(project).steps.flatMap((step) => step.joints).find((j) => j.joint.key === deep.key)!;
    expect([thick.mixed, thick.qty, thick.fastener]).toEqual([false, 1, "screws"]);
  });

  it("keeps joint choices through a share link, minus anything stale", () => {
    const project = bench();
    const joint = findJoints(project.parts)[0];
    const raw = JSON.parse(JSON.stringify(project));
    raw.joints = { [joint.key]: { fastener: "bracket", qty: 2.4 }, "gone|also": { fastener: "glue" }, [`${joint.a}|x`]: { fastener: "nails" } };
    raw.planDone = { [`part:${joint.a}`]: true, "part:gone": true, "prep:hardware": true };
    raw.planNotes = [{ text: "Oil" }];
    raw.products = { "hw:screw:5x90": { byggmax: { url: "", price: 89, pack: 100 } }, "hw:<script>": { byggmax: { url: "", price: 1 } } };
    const back = sanitizeProject(raw)!;
    expect(back.joints).toEqual({ [joint.key]: { fastener: "bracket", qty: 2 } });
    // Placed screws and nails survive, tidied up: each slot once, a screw before a nail in the same one.
    raw.joints = { [joint.key]: { fastener: "nails", screws: [3, 0, 3, 9, "1"], nails: [3, 4, 2] } };
    expect(sanitizeProject(raw)!.joints).toEqual({ [joint.key]: { fastener: "screws", screws: [0, 3], nails: [2, 4] } });
    raw.joints = { [joint.key]: { fastener: "glue", screws: [0] } };
    expect(sanitizeProject(raw)!.joints).toEqual({ [joint.key]: { fastener: "glue" } });
    // A project saved when a joint was all one kind kept its slots as `spots`.
    raw.joints = { [joint.key]: { fastener: "nails", spots: [3, 0] } };
    expect(sanitizeProject(raw)!.joints).toEqual({ [joint.key]: { fastener: "nails", nails: [0, 3] } });
    expect(back.planDone).toEqual({ [`part:${joint.a}`]: true, "prep:hardware": true });
    expect(back.planNotes.map((n) => [n.text, n.done])).toEqual([["Oil", false]]);
    expect(back.products).toEqual({ "hw:screw:5x90": { byggmax: { url: "", price: 89, pack: 100 } } });
  });
});

describe("finishes", () => {
  const board = defaultStock().find((s) => s.id === "l-45x95")!;

  it("searches the stores for treated wood by its treatment", () => {
    expect(defaultSearch(board)).toBe("regel 45x95");
    expect(defaultSearch({ ...board, finish: "treated" })).toBe("tryckimpregnerad regel 45x95");
    expect(defaultSearch({ ...board, finish: "painted" })).toBe("regel 45x95");
  });

  it("colours a material by its finish and back again", () => {
    const green = finishColor(board, "treated");
    expect(green).not.toBe(board.color);
    expect(finishColor({ ...board, color: green, finish: "treated" }, "untreated")).toBe(board.color);
    expect(finishColor({ ...board, color: "#123456" }, "painted")).toBe("#123456");
  });

  it("names the finish beside the size, and keeps it through a save", () => {
    expect(stockLabel(board)).toBe("45 × 95");
    expect(stockLabel({ ...board, finish: "treated" })).toBe("45 × 95, pressure-treated, green");
    const project = emptyProject("Deck");
    project.stock = project.stock.map((s) => (s.id === board.id ? { ...s, finish: "brown" as const } : s));
    const saved = sanitizeProject(JSON.parse(JSON.stringify(project)))!;
    expect(saved.stock.find((s) => s.id === board.id)!.finish).toBe("brown");
    expect(sanitizeProject({ ...project, stock: [{ ...board, finish: "glitter" }] })!.stock[0].finish).toBeUndefined();
  });
});

describe("rotating a part about its own axis", () => {
  // A leg standing up: its length runs along world Y, so a turn about its length is a turn about world Y.
  const standing: [number, number, number] = [0, 0, 90];
  const leg = (rotation: [number, number, number]) => ({ ...makePart(defaultStock()[2], { name: "Leg" }), rotation });

  it("turns about the axis as it lies after earlier turns", () => {
    const own = worldVertices(leg(rotateAboutOwnAxis(standing, 0, 30)));
    const world = worldVertices(leg(rotateAboutWorldAxis(standing, 1, 30)));
    own.forEach((v, i) => expect(v.distanceTo(world[i])).toBeLessThan(0.5));
    // And it is not the same as turning about world X, which would tip the leg over.
    const tipped = worldVertices(leg(rotateAboutWorldAxis(standing, 0, 30)));
    expect(Math.max(...own.map((v, i) => v.distanceTo(tipped[i])))).toBeGreaterThan(50);
  });

  it("comes back where it started", () => {
    const back = rotateAboutOwnAxis(rotateAboutOwnAxis(standing, 2, 45), 2, -45);
    back.forEach((v, i) => expect(v).toBeCloseTo(standing[i], 1));
  });
});

describe("layers", () => {
  const project = () => {
    const p = emptyProject("Deck");
    const board = p.stock[0];
    p.layers = [{ id: "frame", name: "Frame" }, { id: "deck", name: "Decking", hidden: true }, { id: "empty", name: "Nothing in it" }];
    p.parts = [
      makePart(board, { id: "a", layerId: "frame" }),
      makePart(board, { id: "b", layerId: "deck" }),
      makePart(board, { id: "c" }),
      makePart(board, { id: "d", layerId: "gone" }),
    ];
    return p;
  };

  it("leaves the parts of a hidden layer out of the view", () => {
    expect(visibleParts(project()).map((p) => p.id)).toEqual(["a", "c", "d"]);
  });

  it("keeps layers through a save, without the empty ones or parts pointing nowhere", () => {
    const saved = sanitizeProject(JSON.parse(JSON.stringify(project())))!;
    expect(saved.layers).toEqual([{ id: "frame", name: "Frame" }, { id: "deck", name: "Decking", hidden: true }]);
    expect(saved.parts.map((p) => p.layerId)).toEqual(["frame", "deck", undefined, undefined]);
  });

  it("reads a project saved before layers existed", () => {
    const { layers: _none, ...old } = project();
    expect(sanitizeProject(JSON.parse(JSON.stringify(old)))!.layers).toEqual([]);
  });
});

describe("custom sizes", () => {
  it("makes a board size that is the same in every project", () => {
    const lath = customLumber(45, 25);
    expect(lath).toMatchObject({ id: "c-45x25", kind: "lumber", name: "45 × 25", thickness: 45, width: 25 });
    expect(lath.lengths.length).toBeGreaterThan(0);
    expect(isBuiltInStock(lath.id)).toBe(false);
    expect(isBuiltInStock("l-45x95")).toBe(true);
    expect(defaultSearch(lath)).toBe("regel 45x25");
  });
});
