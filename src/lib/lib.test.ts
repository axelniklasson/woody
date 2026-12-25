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
import { customLumber, defaultStock, distinctLayers, emptyProject, finishColor, isBuiltInStock, makePart, sanitizeProject, stockLabel, visibleParts, type Built } from "./stock";
import { cleanProductUrl, defaultSearch, storeById, STORES } from "./stores";
import * as templates from "./templates";
import * as buildings from "./buildings";
import { checkCabin, checkRoof, checkShelter, type Check, type Loading } from "./structure";

// The assertions below are written against the English text.
setLang("en");

// Most of the tests only look at the parts a template makes, not the layers it sorts them into.
const buildTable = (o: templates.TableOptions) => templates.buildTable(o).parts;
const buildBox = (o: templates.BoxOptions) => templates.buildBox(o).parts;
const buildCabin = (o: buildings.CabinOptions) => buildings.buildCabin(o).parts;
const buildRoof = (o: buildings.RoofOptions) => buildings.buildRoof(o).parts;
const buildShelter = (o: buildings.ShelterOptions) => buildings.buildShelter(o).parts;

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

describe("buildings", () => {
  const roof = { rafterStock: byId("l-45x145"), battenStock: byId("l-22x95"), spacing: 600, pitch: 22, overhang: 300 };
  const cabin = { ...roof, kind: "gable" as const, length: 3000, depth: 2400, wallHeight: 2100, studSpacing: 600, studStock: byId("l-45x95"), door: null, floor: null, benches: null };
  const count = (parts: Part[], name: string) => parts.filter((p) => p.name === name).length;
  /** Every part is held by another, none run into each other, and none is longer than its stock comes. */
  const sound = (parts: Part[]) => {
    expect(findOverlaps(parts).size).toBe(0);
    const held = new Set(findJoints(parts).flatMap((j) => [j.a, j.b]));
    expect(parts.filter((p) => !held.has(p.id)).map((p) => p.name)).toEqual([]);
    expect(parts.filter(cutsCollide)).toEqual([]);
    expect(Math.max(...parts.map((p) => p.length))).toBeLessThanOrEqual(4800);
    // Positions are kept to a tenth of a millimetre.
    expect(projectBounds(parts)!.min[1]).toBeCloseTo(0, 0);
  };

  it("builds a pitched roof that covers the walls plus its overhang", () => {
    const parts = buildRoof({ ...roof, kind: "gable", length: 3600, span: 3000, height: 0 });
    sound(parts);
    const b = projectBounds(parts)!;
    expect(b.max[0] - b.min[0]).toBeCloseTo(3600 + 2 * 300);
    // Rafters at 600 centres along 3600, on both sides of one ridge board.
    expect(count(parts, "Rafter")).toBe(14);
    expect(count(parts, "Ridge board")).toBe(1);
    // A tie beam from wall to wall beside every pair, so the rafters cannot push the walls apart.
    const ties = parts.filter((p) => p.name === "Tie beam");
    expect(ties.map((p) => p.length)).toEqual(Array(7).fill(3000));
    const rafter = parts.find((p) => p.name === "Rafter")!;
    expect([Math.abs(rafter.startCut.miter), Math.abs(rafter.endCut.miter)]).toEqual([22, 22]);
    // The eaves reach 300 past the walls, measured level.
    expect(b.max[2]).toBeGreaterThanOrEqual(1500 + 300);
    expect(b.max[2]).toBeLessThan(1500 + 300 + 95);
  });

  it("builds a single slope that rises by the pitch from wall to wall", () => {
    const parts = buildRoof({ ...roof, kind: "lean", pitch: 10, length: 3600, span: 3000, height: 0 });
    sound(parts);
    const rafter = parts.find((p) => p.name === "Rafter")!;
    const corners = worldVertices(rafter);
    const lowest = Math.min(...corners.map((v) => v.y));
    const highest = Math.max(...corners.map((v) => v.y));
    // From eave to top end the underside climbs 3600 x tan 10, and the top edge sits a rafter's depth above it.
    expect(highest - lowest).toBeCloseTo(3600 * Math.tan((10 * Math.PI) / 180) + 145 / Math.cos((10 * Math.PI) / 180), 0);
  });

  it("builds a shelter on posts with a beam along each row", () => {
    const parts = buildShelter({ ...roof, pitch: 10, length: 3000, depth: 2000, height: 2000, postStock: customLumber(95, 95), beamStock: byId("l-45x145"), railStock: byId("l-45x70") });
    sound(parts);
    expect(count(parts, "Post")).toBe(6);
    expect(count(parts, "Beam")).toBe(2);
    const posts = parts.filter((p) => p.name === "Post").map((p) => p.length);
    // The back posts carry a beam whose top is at the height asked for; the front ones are taller.
    expect(Math.min(...posts)).toBeCloseTo(2000 - 145);
    expect(Math.max(...posts)).toBeGreaterThan(2000);
    expect(count(buildShelter({ ...roof, length: 5400, depth: 3200, height: 2300, postStock: customLumber(95, 95), beamStock: byId("l-45x145"), railStock: null }), "Rail")).toBe(0);
  });

  it("frames a shed with a door, a floor and gable studs", () => {
    const parts = buildCabin({ ...cabin, door: { wall: "front", width: 900, height: 1900 }, floor: { joistStock: byId("l-45x145"), panelStock: byId("s-ply18") } });
    sound(parts);
    const walls = parts.filter((p) => ["Bottom plate", "Top plate", "Stud"].includes(p.name));
    const b = projectBounds(walls)!;
    expect(b.max[0] - b.min[0]).toBeCloseTo(3000);
    expect(b.max[2] - b.min[2]).toBeCloseTo(2400);
    // The walls stand on the floor, and are as tall as asked from there.
    expect(b.min[1]).toBeCloseTo(145 + 18);
    expect(b.max[1] - b.min[1]).toBeCloseTo(2100);
    // The bottom plate stops either side of the door, with a header over it.
    const header = parts.find((p) => p.name === "Header")!;
    // It reaches a stud's thickness past the opening each side, onto the jack studs that carry it.
    expect(header.length).toBeCloseTo(900 + 2 * 45);
    expect(header.position[1] - 145 / 2 - b.min[1]).toBeCloseTo(1900);
    expect(parts.filter((p) => p.name === "Jack stud").map((p) => [Math.abs(p.position[0]), p.length])).toEqual([[472.5, 1855], [472.5, 1855]]);
    expect(parts.some((p) => p.name === "Bottom plate" && Math.abs(p.position[0]) < 450 && p.position[2] > 1000)).toBe(false);
    // Gable studs are cut to the roof pitch at the top.
    const gable = parts.filter((p) => p.name === "Gable stud");
    expect(gable.length).toBeGreaterThan(0);
    expect(gable.every((p) => Math.abs(p.endCut.bevel) === 22 && p.startCut.bevel === 0)).toBe(true);
  });

  it("frames a garage on a slab with the door in the end", () => {
    const parts = buildCabin({ ...cabin, length: 6000, depth: 3600, wallHeight: 2400, spacing: 1200, studStock: byId("l-45x145"), door: { wall: "end", width: 2500, height: 2100 } });
    sound(parts);
    expect(count(parts, "Joist")).toBe(0);
    const header = parts.find((p) => p.name === "Header")!;
    expect(header.length).toBeCloseTo(2500 + 2 * 45);
    expect(header.position[0]).toBeGreaterThan(2800);
    // 6 m of plate is more than the timber comes in, so it is made of two lengths.
    expect(parts.filter((p) => p.name === "Top plate" && p.length === 3000)).toHaveLength(4);
  });

  it("frames a sauna with a single slope and two benches", () => {
    const parts = buildCabin({
      ...cabin, kind: "lean", pitch: 8, length: 2400, depth: 2000, door: { wall: "front", width: 700, height: 1900 },
      floor: { joistStock: byId("l-45x145"), panelStock: byId("s-ply18") }, benches: { frameStock: byId("l-45x70"), slatStock: byId("l-22x95") },
    });
    sound(parts);
    // The front wall is taller than the back by the rise of the roof between them.
    const tops = parts.filter((p) => p.name === "Top plate" && p.rotation[1] === 0).map((p) => p.position[1]);
    expect(Math.max(...tops) - Math.min(...tops)).toBeCloseTo((2000 - 95) * Math.tan((8 * Math.PI) / 180), 0);
    // Slats at two heights: an upper bench at 1000 and a lower one at 500 above the floor.
    const slats = [...new Set(parts.filter((p) => p.name === "Bench slat").map((p) => Math.round(p.position[1] + 11 - 163)))];
    expect(slats.sort((a, b) => a - b)).toEqual([500, 1000]);
    // Too shallow to stand in front of two: only the upper bench, on its six legs.
    expect(count(buildCabin({ ...cabin, depth: 1400, benches: { frameStock: byId("l-45x70"), slatStock: byId("l-22x95") } }), "Bench leg")).toBe(6);
  });
});

describe("template layers", () => {
  const roof = { rafterStock: byId("l-45x145"), battenStock: byId("l-22x95"), spacing: 600, pitch: 22, overhang: 300 };
  const cabin = { ...roof, kind: "gable" as const, length: 3000, depth: 2400, wallHeight: 2100, studSpacing: 600, studStock: byId("l-45x95"), door: { wall: "end" as const, width: 900, height: 1900 }, floor: null, benches: null };
  /** Layer name to the names of the parts in it; fails if a part is in no layer or one that does not exist. */
  const sorted = (built: Built) => {
    const names = new Map(built.layers.map((layer) => [layer.id, layer.name]));
    const groups: Record<string, string[]> = Object.fromEntries(built.layers.map((layer) => [layer.name, []]));
    for (const part of built.parts) {
      expect(names.has(part.layerId!)).toBe(true);
      const group = groups[names.get(part.layerId!)!];
      if (!group.includes(part.name)) group.push(part.name);
    }
    return groups;
  };

  it("sorts furniture into what stands and what lies on top", () => {
    const table = templates.buildTable({ length: 1500, width: 700, height: 900, overhang: 30, stretchers: false, legStock: byId("l-45x95"), railStock: byId("l-45x95"), topStock: byId("s-ply18") });
    expect(sorted(table)).toEqual({ Base: ["Leg", "Apron, long", "Apron, short"], Top: ["Top"] });
    const box = { length: 600, width: 400, height: 300, corners: "butt" as const, sideStock: byId("s-ply18") };
    expect(sorted(templates.buildBox({ ...box, bottomStock: byId("s-ply12") }))).toEqual({ Sides: ["Front", "Back", "Left end", "Right end"], Bottom: ["Bottom"] });
    // Nothing to put in a layer, no layer.
    expect(templates.buildBox({ ...box, bottomStock: null }).layers.map((layer) => layer.name)).toEqual(["Sides"]);
  });

  it("gives a building a layer for the floor, each wall, the roof and the benches", () => {
    const sauna = buildings.buildCabin({ ...cabin, floor: { joistStock: byId("l-45x145"), panelStock: byId("s-ply18") }, benches: { frameStock: byId("l-45x70"), slatStock: byId("l-22x95") } });
    const groups = sorted(sauna);
    expect(Object.keys(groups)).toEqual(["Floor", "Front wall", "Back wall", "Left end wall", "Right end wall", "Roof", "Benches"]);
    expect(groups.Floor).toEqual(["Rim joist", "Joist", "Floor panel"]);
    expect(groups["Back wall"]).toEqual(["Bottom plate", "Top plate", "Stud"]);
    // The door is in the right end; both ends take the studs that fill the gable.
    expect(groups["Left end wall"]).toEqual(["Bottom plate", "Top plate", "Stud", "Gable stud"]);
    expect(groups["Right end wall"]).toEqual(expect.arrayContaining(["Jack stud", "Header", "Gable stud"]));
    expect(groups.Roof).toEqual(["Rafter", "Batten", "Ridge board", "Tie beam"]);
    expect(groups.Benches).toEqual(["Bench leg", "Bench rail", "Bench slat"]);
    // Each wall's parts are where its name says.
    const layer = (name: string) => sauna.parts.filter((p) => p.layerId === sauna.layers.find((l) => l.name === name)!.id);
    expect(layer("Front wall").every((p) => p.position[2] > 1100)).toBe(true);
    expect(layer("Back wall").every((p) => p.position[2] < -1100)).toBe(true);
    expect(layer("Left end wall").every((p) => p.position[0] < -1400)).toBe(true);
    expect(layer("Right end wall").every((p) => p.position[0] > 1400)).toBe(true);
    // On a slab and without benches those layers are not made.
    expect(buildings.buildCabin(cabin).layers.map((l) => l.name)).toEqual(["Front wall", "Back wall", "Left end wall", "Right end wall", "Roof"]);
  });

  it("sorts a shelter into frame, rails and roof", () => {
    const shelter = { ...roof, pitch: 10, length: 3000, depth: 2000, height: 2000, postStock: customLumber(95, 95), beamStock: byId("l-45x145") };
    expect(sorted(buildings.buildShelter({ ...shelter, railStock: byId("l-45x70") }))).toEqual({ Frame: ["Post", "Beam"], Rails: ["Rail"], Roof: ["Rafter", "Batten"] });
    expect(buildings.buildShelter({ ...shelter, railStock: null }).layers.map((l) => l.name)).toEqual(["Frame", "Roof"]);
    expect(buildings.buildRoof({ ...roof, kind: "lean", length: 3600, span: 3000, height: 0 }).layers.map((l) => l.name)).toEqual(["Roof"]);
  });

  it("renames layers that would share a name with one already in the project", () => {
    const first = buildings.buildCabin(cabin).layers;
    const second = distinctLayers(first, buildings.buildCabin(cabin).layers);
    expect(second.map((l) => l.name)).toEqual(["Front wall 2", "Back wall 2", "Left end wall 2", "Right end wall 2", "Roof 2"]);
    const third = distinctLayers([...first, ...second], buildings.buildRoof({ ...roof, kind: "gable", length: 3600, span: 3000, height: 0 }).layers);
    expect(third.map((l) => l.name)).toEqual(["Roof 3"]);
    // The ids are untouched, so the parts still point at their layers.
    expect(second.map((l) => l.id)).not.toEqual(first.map((l) => l.id));
    expect(distinctLayers([], first)).toEqual(first);
  });
});

describe("load paths", () => {
  const roof = { rafterStock: byId("l-45x145"), battenStock: byId("l-22x95"), spacing: 1200, pitch: 22, overhang: 300 };
  const near = (parts: Part[], name: string, axis: 0 | 2, at: number) => parts.some((p) => p.name === name && Math.abs(p.position[axis] - at) < 45);

  it("puts a stud under every rafter, whatever the two spacings", () => {
    const parts = buildCabin({ ...roof, kind: "gable", length: 4000, depth: 3000, wallHeight: 2400, studSpacing: 600, studStock: byId("l-45x95"), door: null, floor: null, benches: null });
    for (const side of [-1, 1]) {
      const wall = parts.filter((p) => p.name === "Stud" && Math.sign(p.position[2]) === side && Math.abs(p.position[2]) > 1400);
      for (const rafter of parts.filter((p) => p.name === "Rafter")) expect(near(wall, "Stud", 0, rafter.position[0])).toBe(true);
    }
    // The end walls tie the long walls together, so only the pairs between them get a tie beam.
    expect(parts.filter((p) => p.name === "Tie beam")).toHaveLength(parts.filter((p) => p.name === "Rafter").length / 2 - 2);
    expect(findOverlaps(parts).size).toBe(0);
  });

  it("joins long timber only where something carries the joint", () => {
    const shelter = buildShelter({ ...roof, pitch: 6, spacing: 600, length: 5400, depth: 3200, height: 2300, postStock: customLumber(95, 95), beamStock: byId("l-45x145"), railStock: null });
    const beams = shelter.filter((p) => p.name === "Beam");
    expect(beams).toHaveLength(4);
    for (const beam of beams) {
      const joint = beam.position[0] + (beam.position[0] < 0 ? 1 : -1) * (beam.length / 2);
      expect(near(shelter, "Post", 0, joint)).toBe(true);
    }
    const battens = shelter.filter((p) => p.name === "Batten");
    expect(battens.length).toBeGreaterThan(6);
    for (const batten of battens.filter((p) => p.position[0] < 0)) expect(near(shelter, "Rafter", 0, batten.position[0] + batten.length / 2)).toBe(true);
    // 6 m of top plate comes in two lengths, with a stud under where they meet.
    const garage = buildCabin({ ...roof, kind: "gable", length: 6000, depth: 3600, wallHeight: 2400, studSpacing: 600, studStock: byId("l-45x145"), door: null, floor: null, benches: null });
    expect(near(garage.filter((p) => p.position[2] > 1700), "Stud", 0, 0)).toBe(true);
  });
});

describe("load check", () => {
  const stout = customLumber(45, 195);
  const roof = { rafterStock: byId("l-45x145"), battenStock: byId("l-22x95"), spacing: 1200, pitch: 22, overhang: 300 };
  const garage = { ...roof, kind: "gable" as const, overhang: 400, length: 6000, depth: 3600, wallHeight: 2400, studSpacing: 600, studStock: byId("l-45x145"), door: { wall: "end" as const, width: 2500, height: 2100 }, floor: null, benches: null };
  const shed = { ...roof, kind: "gable" as const, pitch: 27, spacing: 600, length: 3000, depth: 2400, wallHeight: 2100, studSpacing: 600, studStock: byId("l-45x95"), door: { wall: "front" as const, width: 900, height: 1900 }, floor: { joistStock: byId("l-45x145"), panelStock: byId("s-ply18") }, benches: null };
  const carport = { ...roof, pitch: 6, spacing: 600, length: 5400, depth: 3200, height: 2300, postStock: customLumber(95, 95), beamStock: stout, rafterStock: stout, railStock: null };
  const light = { snow: 2, roofing: "light" as const };
  const named = (checks: Check[], name: string) => checks.find((c) => c.name === name)!;

  it("matches a rafter worked out by hand", () => {
    // 45 x 145 at 1200 centres spanning 1777.5 mm level, pitch 22, snow zone 2 under a light roof.
    const cos = Math.cos((22 * Math.PI) / 180);
    const dead = (0.3 / cos) * 1.2 + (0.045 * 0.145 * 420 * 9.81) / 1000 / cos; // kN/m: roofing, and the rafter itself
    const snow = 0.8 * 2 * 1.2;
    const moment = ((1.35 * dead + 1.5 * snow) * 1.7775 ** 2) / 8; // kNm
    const stress = (moment * 1e6) / ((45 * 145 ** 2) / 6); // MPa
    const rafters = named(checkCabin(garage, light), "Rafters");
    expect(rafters.mode).toBe("bending");
    expect(rafters.use).toBeCloseTo(stress / ((0.8 * 24) / 1.3), 6);
    expect(rafters.use).toBeCloseTo(0.58, 2);
    expect(rafters.advice).toBeUndefined();
  });

  it("matches a floor joist's sag worked out by hand", () => {
    // 45 x 145 at 600 centres spanning 2310 mm under 0.3 dead and 2.0 live, with creep.
    const self = 45 * 145 * 420 * 9.81e-9; // N/mm
    const creeping = (0.3 * 0.6 + self) * 1.8 + 2 * 0.6 * (1 + 0.3 * 0.8);
    const sag = (5 * creeping * 2310 ** 4) / (384 * 11000 * ((45 * 145 ** 3) / 12));
    const joists = named(checkCabin(shed, light), "Floor joists");
    expect(joists.mode).toBe("sag");
    expect(joists.use).toBeCloseTo(sag / (2310 / 300), 6);
    expect(sag).toBeCloseTo(5.5, 1);
  });

  it("passes the templates as they come, in snow zone 2 under a light roof", () => {
    const sauna = { ...shed, kind: "lean" as const, pitch: 8, overhang: 200, length: 2400, depth: 2000, door: { wall: "front" as const, width: 700, height: 1900 } };
    const bikeShed = { ...carport, pitch: 10, overhang: 200, length: 3000, depth: 2000, height: 2000, rafterStock: byId("l-45x95"), beamStock: byId("l-45x145") };
    const all = [
      checkCabin(shed, light),
      checkCabin({ ...garage, rafterStock: stout }, light),
      checkCabin(sauna, light),
      checkShelter(bikeShed, light),
      checkShelter(carport, light),
      checkRoof({ ...roof, kind: "gable", pitch: 27, spacing: 600, length: 3600, span: 3000, height: 0 }, light),
    ];
    expect(all.flat().filter((c) => c.use > 1).map((c) => c.name)).toEqual([]);
    expect(all.map((checks) => checks.map((c) => c.name))).toEqual([
      ["Rafters", "Tie beams", "Studs", "Header over the door", "Floor joists"],
      ["Rafters", "Tie beams", "Studs", "Header over the door"],
      ["Rafters", "Studs", "Header over the door", "Floor joists"],
      ["Rafters", "Beams", "Posts"],
      ["Rafters", "Beams", "Posts"],
      ["Rafters", "Tie beams"],
    ]);
  });

  it("asks for more timber as the load grows", () => {
    const use = (loading: Loading) => named(checkCabin(garage, loading), "Rafters").use;
    expect(use({ snow: 3.5, roofing: "light" })).toBeGreaterThan(use(light));
    expect(use({ snow: 2, roofing: "tiles" })).toBeGreaterThan(use(light));
    // A steep roof sheds snow: above 30 degrees the snow on it thins out.
    const steep = (pitch: number) => named(checkRoof({ ...roof, kind: "lean", pitch, length: 3600, span: 3000, height: 0 }, { snow: 5.5, roofing: "light" }), "Rafters").use;
    expect(steep(45)).toBeLessThan(steep(30));

    // The garage door's header in 45 x 145 sags too much; the next size up does it.
    const header = named(checkCabin(garage, light), "Header over the door");
    expect(header.use).toBeGreaterThan(1);
    expect(header.mode).toBe("sag");
    expect(header.advice).toContain("45 × 170");
    // Rafters at 900 across a 3.1 m carport want deeper timber.
    const rafters = named(checkShelter({ ...carport, spacing: 900, rafterStock: byId("l-45x145") }, light), "Rafters");
    expect(rafters.use).toBeGreaterThan(1);
    expect(rafters.advice).toContain("45 × 195");
    // Under heavy snow the carport's beams crush on their posts whatever their depth.
    const beams = named(checkShelter(carport, { snow: 5.5, roofing: "tiles" }), "Beams");
    expect(beams.mode).toBe("crushing");
    expect(beams.advice).toContain("glulam");
  });

  it("works out the pull in a pitched roof's tie beams", () => {
    const ties = named(checkCabin(garage, light), "Tie beams");
    // Load per metre of rafter, times a quarter of the width over the rise.
    expect(ties.note).toContain("7.7 kN");
    expect(ties.note).toContain("10 screws");
    expect(ties.use).toBeCloseTo(10 / 24);
    // A nearly flat pitched roof pushes its walls apart harder than screws can hold.
    const flat = named(checkRoof({ ...roof, kind: "gable", pitch: 5, length: 3600, span: 3600, height: 0 }, light), "Tie beams");
    expect(flat.mode).toBe("fixing");
    expect(flat.use).toBeGreaterThan(1);
    expect(flat.advice).toContain("steeper");
    // A single slope does not push outwards at all.
    expect(checkRoof({ ...roof, kind: "lean", length: 3600, span: 3000, height: 0 }, light).map((c) => c.name)).toEqual(["Rafters"]);
  });

  it("checks slender posts and studs for buckling", () => {
    const tall = named(checkShelter({ ...carport, height: 4500, postStock: byId("l-45x95") }, light), "Posts");
    expect(tall.mode).toBe("buckling");
    expect(tall.use).toBeGreaterThan(1);
    expect(named(checkShelter(carport, light), "Posts").use).toBeLessThan(0.5);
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
    const box = templates.buildBox({
      length: 600, width: 400, height: 300, corners: "miter",
      sideStock: byId("s-ply18"), bottomStock: byId("s-ply12"),
    });
    project.parts = box.parts;
    project.layers = box.layers;
    const payload = await encodeProject(project);
    expect(payload).toMatch(/^1\.[A-Za-z0-9_-]+$/);
    const back = await decodeProject(payload);
    expect(back!.name).toBe("Planter");
    expect(back!.parts.map(({ id: _id, ...p }) => p)).toEqual(project.parts.map(({ id: _id, ...p }) => p));
    expect(back!.layers).toEqual(box.layers);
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
