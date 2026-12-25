import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Grid, Line, OrbitControls } from "@react-three/drei";
import { BufferAttribute, BufferGeometry, CanvasTexture, DoubleSide, LinearFilter, Plane, Quaternion, Raycaster, SRGBColorSpace, Vector2, Vector3, type Group, type Mesh, type PerspectiveCamera, type Ray, type Sprite } from "three";
import { useShallow } from "zustand/react/shallow";
import type { Part, Project, Vec3 } from "../types";
import { buildEdgeData, buildMeshData, localVertices, partMatrix, projectBounds, rotateAboutOwnAxis, round, worldAxes } from "../lib/geometry";
import { findOverlaps } from "../lib/collide";
import { findJoints } from "../lib/joints";
import { fastenerOptions, headDiameter, placedSpots, type Placeable } from "../lib/plan";
import { t } from "../i18n";
import { isMac } from "../lib/keys";
import { snapPosition, snapStretch } from "../lib/snap";
import { visibleParts } from "../lib/stock";
import { selectedIds, useProject, useStore } from "../store";
import { drawHead, HEAD_FILL, HEAD_TEXTURE_PX, HEAD_VARIANTS } from "./fastenerArt";
import { fmt, Icon, useMediaQuery } from "./ui";

const RAD = Math.PI / 180;
const UP = new Vector3(0, 1, 0);

interface Palette {
  accent: string;
  accentInk: string;
  panel: string;
  danger: string;
  edge: string;
  grid: string;
  gridStrong: string;
}

// Keep in step with the colours at the top of styles.css.
const LIGHT: Palette = { accent: "#2264d1", accentInk: "#ffffff", panel: "#ffffff", danger: "#c0352b", edge: "#4a3a28", grid: "#e1e4e8", gridStrong: "#c9ced5" };
const DARK: Palette = { accent: "#6fa4ff", accentInk: "#0d1b33", panel: "#1a1d21", danger: "#ff7b6f", edge: "#1a140d", grid: "#262a30", gridStrong: "#3a3f47" };

export function Viewport() {
  const project = useProject();
  const selectedId = useStore((s) => s.selectedId);
  const moveMode = useStore((s) => s.moveMode);
  const setMoveMode = useStore((s) => s.setMoveMode);
  const select = useStore((s) => s.select);
  const picked = useStore((s) => s.picked);
  const fitTick = useStore((s) => s.fitTick);
  const requestFit = useStore((s) => s.requestFit);
  const showDims = useStore((s) => s.showDims);
  const toggleDims = useStore((s) => s.toggleDims);
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const guides = useStore((s) => s.guides);
  const narrow = useMediaQuery("(max-width: 899px)");
  const palette = dark ? DARK : LIGHT;

  // Parts in a hidden layer are left out of the view, and of what the others snap to.
  const shown = useMemo(() => visibleParts(project), [project.parts, project.layers]);
  const overlaps = useMemo(() => findOverlaps(shown), [shown]);
  const sheets = useMemo(() => new Set(project.stock.filter((x) => x.kind === "sheet").map((x) => x.id)), [project.stock]);
  const fastening = moveMode === "fasten";
  const fastenWith = useStore((s) => s.fastenWith);
  const setFastenWith = useStore((s) => s.setFastenWith);
  const chosen = useStore(useShallow(selectedIds));
  const marks = useMemo(() => fastenerMarks(shown, project.joints, fastening ? fastenWith : null, chosen), [shown, project.joints, fastening, fastenWith, chosen]);

  return (
    <div className="viewport" data-tour="viewport">
      <Canvas
        frameloop="demand"
        dpr={[1, 2]}
        camera={{ position: [2100, 1500, 2600], fov: 38, near: 10, far: 400000 }}
        onPointerMissed={() => select(null)}
      >
        <ambientLight intensity={1.5} />
        <directionalLight position={[2500, 5000, 2000]} intensity={1.9} />
        <directionalLight position={[-3000, 2000, -2500]} intensity={0.7} />
        <Grid
          position={[0, -0.6, 0]}
          infiniteGrid
          cellSize={100}
          sectionSize={1000}
          cellThickness={0.7}
          sectionThickness={1.1}
          cellColor={palette.grid}
          sectionColor={palette.gridStrong}
          fadeDistance={30000}
          fadeStrength={1.5}
        />
        {shown.map((part) => (
          <PartMesh
            key={part.id}
            part={part}
            color={project.stock.find((s) => s.id === part.stockId)?.color ?? "#d2a56c"}
            selected={part.id === selectedId}
            picked={picked.includes(part.id)}
            overlapping={overlaps.has(part.id)}
            showDims={showDims}
            sheet={sheets.has(part.stockId)}
            palette={palette}
          />
        ))}
        {guides.map((g, i) => (
          <Line key={i} points={[g.from, g.to]} color={GUIDE} lineWidth={1.5} depthTest={false} renderOrder={9} raycast={() => null} />
        ))}
        <Fasteners marks={marks} fastening={fastening} palette={palette} />
        {showDims && <OverallDimensions parts={shown} palette={palette} />}
        <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI * 0.95} />
        <SmoothZoom />
        <CameraRig fitKey={`${project.id}:${fitTick}`} />
        <GizmoHelper alignment={narrow ? "top-right" : "bottom-right"} margin={narrow ? [40, 44] : [56, 56]}>
          <GizmoViewport scale={narrow ? 26 : 40} axisColors={["#d1503f", "#4d9a4a", "#3f74d1"]} labelColor="#ffffff" />
        </GizmoHelper>
      </Canvas>

      <div className="viewport-tools">
        <div className="segmented" role="group" aria-label={t("Drag direction")} data-tour="drag-mode">
          <button className={moveMode === "floor" ? "on" : ""} onClick={() => setMoveMode("floor")} title={t("Drag the selected part along the floor")}>
            <Icon name="floor" />
            <span>{t("Slide")}</span>
          </button>
          <button className={moveMode === "height" ? "on" : ""} onClick={() => setMoveMode("height")} title={t("Drag the selected part up and down. Holding {key} while dragging does the same", { key: isMac ? "⌥" : "Alt" })}>
            <Icon name="height" />
            <span>{t("Lift")}</span>
          </button>
          <button
            className={moveMode === "rotate" ? "on" : ""}
            onClick={() => setMoveMode("rotate")}
            title={t("Drag a ring to rotate the selected part. Hold Shift for 15° steps")}
          >
            <Icon name="rotate" />
            <span>{t("Rotate")}</span>
          </button>
          <button className={fastening ? "on" : ""} onClick={() => setMoveMode("fasten")} title={t("Put screws and nails where parts sit against each other")}>
            <Icon name="screw" />
            <span>{t("Fasten")}</span>
          </button>
        </div>
        {fastening && (
          <div className="segmented fasten-with" role="group" aria-label={t("Fasten with")}>
            <button className={fastenWith === "screws" ? "on" : ""} onClick={() => setFastenWith("screws")} title={t("Tap a spot to put a screw there")}>
              <Icon name="screw" />
              <span>{t("Screw")}</span>
            </button>
            <button className={fastenWith === "nails" ? "on" : ""} onClick={() => setFastenWith("nails")} title={t("Tap a spot to put a nail there")}>
              <Icon name="nail" />
              <span>{t("Nail")}</span>
            </button>
          </div>
        )}
        <button className="tool-btn" onClick={requestFit} title={t("Fit the whole project in view")}>
          <Icon name="fit" />
        </button>
        <button className={`tool-btn ${showDims ? "on" : ""}`} onClick={toggleDims} title={t("Show dimensions")} aria-pressed={showDims}>
          <Icon name="ruler" />
        </button>
      </div>

      {overlaps.size > 0 && (
        <div className="viewport-warning" role="status">
          <Icon name="alert" />
          {t("{n} parts overlap", { n: overlaps.size })}
        </div>
      )}
      {project.parts.length === 0 && (
        <div className="viewport-empty">
          <strong>{t("Nothing here yet")}</strong>
          <span>{t("Add a board or start from a template.")}</span>
        </div>
      )}
      {project.parts.length > 0 && !fastening && !selectedId && picked.length === 0 && <div className="viewport-hint">{t("Tap a part to select it, then drag to move")}</div>}
      {project.parts.length > 0 && fastening && (
        <div className="viewport-hint">
          {marks.length === 0
            ? chosen.length > 0
              ? t("Nothing to fasten on this part. It has to sit flat against another part.")
              : t("Nothing to fasten yet. Parts have to sit flat against each other.")
            : fastenWith === "screws"
              ? t("Tap a ring to add a screw, tap a screw to remove it")
              : t("Tap a ring to add a nail, tap a nail to remove it")}
        </div>
      )}
    </div>
  );
}

/** A screw or nail in place, or a spot of a joint that can take one. */
interface FastenerMark {
  id: string;
  jointKey: string;
  slot: number;
  /** Where the head sits, on the outside of the part it goes through. */
  at: Vec3;
  /** Unit direction it is driven in. */
  drive: Vec3;
  state: "open" | Placeable;
  /** Width of the head in mm; 0 for a free spot. */
  head: number;
  /** Which of the drawn angles the head is turned to: no two screws stop at the same one. */
  variant: number;
}

/** Always the same for the same fastener, and looks random between them. */
function variantOf(id: string): number {
  let hash = 0;
  for (let i = 0; i < id.length; i++) hash = (hash * 31 + id.charCodeAt(i)) | 0;
  return (hash >>> 0) % HEAD_VARIANTS;
}

/**
 * The fasteners placed on the parts in view. When `tool` is set (fasten mode) the free spots
 * that can take that fastener come too: those of the selected parts, or of every part when
 * nothing is selected.
 */
function fastenerMarks(parts: Part[], choices: Project["joints"], tool: Placeable | null, chosen: string[]): FastenerMark[] {
  if (!tool && !Object.values(choices).some((choice) => choice.screws?.length || choice.nails?.length)) return [];
  const marks: FastenerMark[] = [];
  for (const joint of findJoints(parts)) {
    const choice = choices[joint.key];
    const placed = placedSpots(joint, choice);
    const heads = { screws: placed.screws.length ? headDiameter(joint, "screws") : 0, nails: placed.nails.length ? headDiameter(joint, "nails") : 0 };
    const free = tool !== null && fastenerOptions(joint).includes(tool) && (chosen.length === 0 || chosen.includes(joint.a) || chosen.includes(joint.b));
    joint.spots.forEach((at, slot) => {
      const id = `${joint.key}:${slot}`;
      const state = placed.screws.includes(slot) ? "screws" : placed.nails.includes(slot) ? "nails" : free ? "open" : null;
      if (at && state) marks.push({ id, jointKey: joint.key, slot, at, drive: joint.drive, state, head: state === "open" ? 0 : heads[state], variant: variantOf(id) });
    });
  }
  return marks;
}

/** Size of the fasten-mode targets on screen, whatever the zoom: small for a mouse, finger-sized for touch. */
const SPOT_PX = { open: 12, screws: 20, nails: 20 };
const SPOT_PX_TOUCH = { open: 16, screws: 24, nails: 24 };
/** From far away a head is drawn no smaller than this across, so it still shows as a dot. */
const MIN_HEAD_PX = 5;
/** A head as it lies on the wood. */
function headTexture(kind: Placeable, variant: number): CanvasTexture {
  const texture = new CanvasTexture(drawHead(kind, variant));
  texture.colorSpace = SRGBColorSpace;
  // Stays sharp when the face it lies on is seen at a low angle.
  texture.anisotropy = 8;
  return texture;
}

/** A fasten-mode target: a ring for a free spot, or the head in place, ringed so it reads as something to tap. */
function spotTexture(state: FastenerMark["state"], palette: Palette, variant = 0): CanvasTexture {
  const size = HEAD_TEXTURE_PX;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const ring = (radius: number, width: number, color: string) => {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, radius, 0, Math.PI * 2);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  if (state === "open") {
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size * 0.39, 0, Math.PI * 2);
    ctx.fillStyle = "#ffffff";
    ctx.fill();
    ring(size * 0.39, size * 0.14, palette.accent);
  } else {
    ctx.drawImage(drawHead(state, variant), 0, 0);
    ring(size * 0.44, size * 0.1, "#ffffff");
    ring(size * 0.44, size * 0.055, palette.accent);
  }
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/**
 * Screws and nails. Outside fasten mode they are heads on the wood; in it, they and the free
 * spots are targets to tap, drawn over the model so none hides behind another part.
 */
function Fasteners({ marks, fastening, palette }: { marks: FastenerMark[]; fastening: boolean; palette: Palette }) {
  const targets = useMemo(
    () => ({
      open: [spotTexture("open", palette)],
      screws: VARIANTS.map((variant) => spotTexture("screws", palette, variant)),
      nails: VARIANTS.map((variant) => spotTexture("nails", palette, variant)),
    }),
    [palette],
  );
  const heads = useMemo(
    () => ({ screws: VARIANTS.map((variant) => headTexture("screws", variant)), nails: VARIANTS.map((variant) => headTexture("nails", variant)) }),
    [],
  );
  useEffect(() => () => Object.values(targets).flat().forEach((texture) => texture.dispose()), [targets]);
  useEffect(() => () => Object.values(heads).flat().forEach((texture) => texture.dispose()), [heads]);
  if (fastening) return marks.map((mark) => <SpotTarget key={mark.id} mark={mark} texture={targets[mark.state][mark.state === "open" ? 0 : mark.variant]} />);
  return marks.map((mark) => mark.state !== "open" && <Head key={mark.id} mark={mark} texture={heads[mark.state][mark.variant]} />);
}

const VARIANTS = Array.from({ length: HEAD_VARIANTS }, (_, variant) => variant);
const FORWARD = new Vector3(0, 0, 1);

/** A head on the wood at its real size. */
function Head({ mark, texture }: { mark: FastenerMark; texture: CanvasTexture }) {
  const mesh = useRef<Mesh>(null);
  const [position, quaternion] = useMemo(() => {
    const out = new Vector3(...mark.drive).negate();
    // A hair off the surface, so the wood does not show through it.
    const place = new Vector3(...mark.at).addScaledVector(out, 0.4);
    return [place, new Quaternion().setFromUnitVectors(FORWARD, out)];
  }, [mark.at, mark.drive]);
  // Life size up close; from across the room it is held at a few pixels so it does not vanish.
  useFrame(({ camera, size }) => {
    if (!mesh.current) return;
    const eye = camera as PerspectiveCamera;
    const pixels = (mark.head * size.height) / (2 * eye.position.distanceTo(position) * Math.tan((eye.fov * RAD) / 2));
    mesh.current.scale.setScalar(Math.max(1, MIN_HEAD_PX / pixels));
  });
  return (
    <mesh ref={mesh} position={position} quaternion={quaternion} raycast={() => null}>
      <circleGeometry args={[mark.head / 2 / HEAD_FILL, 32]} />
      {/* Drawn with its own light and shade, so it is shown as drawn: the scene's lights would wash the metal out. */}
      <meshBasicMaterial map={texture} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-4} polygonOffsetUnits={-4} />
    </mesh>
  );
}

function SpotTarget({ mark, texture }: { mark: FastenerMark; texture: CanvasTexture }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const viewHeight = useThree((s) => s.size.height);
  const toggleFastener = useStore((s) => s.toggleFastener);
  const sprite = useRef<Sprite>(null);
  const touch = useMediaQuery("(pointer: coarse)");
  const scale = ((touch ? SPOT_PX_TOUCH : SPOT_PX)[mark.state] * 2 * Math.tan((camera.fov * RAD) / 2)) / viewHeight;
  // A spot on a face turned away from the camera is on the far side of its part: leave it out.
  useFrame(({ camera: eye }) => {
    if (!sprite.current) return;
    const [x, y, z] = mark.at;
    const [dx, dy, dz] = mark.drive;
    sprite.current.visible = (eye.position.x - x) * dx + (eye.position.y - y) * dy + (eye.position.z - z) * dz < 0;
  });
  return (
    <sprite
      ref={sprite}
      position={mark.at}
      scale={[scale, scale, 1]}
      renderOrder={11}
      userData={{ handle: true }}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        e.stopPropagation();
        if (e.delta <= 5) toggleFastener(mark.jointKey, mark.slot);
      }}
      onPointerOver={() => (document.body.style.cursor = "pointer")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} depthWrite={false} transparent toneMapped={false} />
    </sprite>
  );
}

/** Alignment guides, in the pink design tools use so they read apart from the blue selection. */
const GUIDE = "#f0308c";

interface PartMeshProps {
  part: Part;
  color: string;
  selected: boolean;
  /** One of several parts selected together: outlined like the selected part, without its handles. */
  picked: boolean;
  overlapping: boolean;
  showDims: boolean;
  /** Sheet parts can be stretched in width as well as length. */
  sheet: boolean;
  palette: Palette;
}

function PartMesh({ part, color, selected, picked, overlapping, showDims, sheet, palette }: PartMeshProps) {
  const lit = selected || picked;
  const rotating = useStore((st) => st.moveMode === "rotate");
  const fastening = useStore((st) => st.moveMode === "fasten");
  const endHint = useStore((st) => (selected ? st.endHint : null));
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const drag = useRef<{ plane: Plane; start: Vector3; origins: Map<string, Vec3>; lift: boolean; moved: boolean; copy: boolean } | null>(null);
  const { length, width, thickness, startCut, endCut } = part;

  const [geometry, edges] = useMemo(() => {
    const shape = { length, width, thickness, startCut, endCut } as Part;
    const mesh = buildMeshData(shape);
    const g = new BufferGeometry();
    g.setAttribute("position", new BufferAttribute(mesh.positions, 3));
    g.setAttribute("normal", new BufferAttribute(mesh.normals, 3));
    g.computeBoundingSphere();
    const e = new BufferGeometry();
    e.setAttribute("position", new BufferAttribute(buildEdgeData(shape), 3));
    return [g, e];
  }, [length, width, thickness, startCut, endCut]);

  useEffect(
    () => () => {
      geometry.dispose();
      edges.dispose();
    },
    [geometry, edges],
  );

  /** The plane a drag moves in: the floor, or for lifting an upright plane facing the camera. */
  const dragPlane = (lift: boolean, through: Vector3) => {
    const normal = UP.clone();
    if (lift) {
      camera.getWorldDirection(normal);
      normal.y = 0;
      if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
      normal.normalize();
    }
    return new Plane().setFromNormalAndCoplanarPoint(normal, through);
  };

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    const store = useStore.getState();
    // Dragging one of several selected parts takes the others along.
    const chosen = selectedIds(store);
    const group = chosen.includes(part.id) ? chosen : [part.id];
    // Holding ⌘ (Ctrl elsewhere) drags a copy out of any part, selected or not. With several
    // parts selected, Alt (Option) does too, and lifts the copy: a second tier in one drag.
    const copy = (isMac ? e.metaKey : e.ctrlKey) || (e.altKey && group.length > 1);
    // In fasten mode a part stays put: a drag over it turns the view.
    if ((!lit && !copy) || e.button !== 0 || store.moveMode === "fasten") return;
    // A handle under the pointer takes the drag, even when the part's own surface is in front of it.
    if (e.intersections.some((hit) => hit.object.userData.handle)) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const parts = store.projects[store.currentId].parts;
    const lift = store.moveMode === "height" || e.altKey;
    drag.current = {
      plane: dragPlane(lift, e.point),
      start: e.point.clone(),
      origins: new Map(group.map((id) => [id, parts.find((p) => p.id === id)!.position])),
      lift,
      moved: false,
      copy,
    };
    if (controls) controls.enabled = false;
  };

  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const hit = e.ray.intersectPlane(d.plane, new Vector3());
    if (!hit) return;
    const reach = camera.position.distanceTo(hit);
    const store = useStore.getState();
    // Alt (Option) lifts for as long as it is held. Pressing or letting go of it mid-drag
    // carries on from where the parts are now, in the other direction.
    const lift = store.moveMode === "height" || e.altKey;
    if (lift !== d.lift) {
      const now = store.projects[store.currentId].parts;
      d.origins = new Map([...d.origins.keys()].map((id) => [id, now.find((p) => p.id === id)!.position]));
      d.plane = dragPlane(lift, hit);
      d.start = hit.clone();
      d.lift = lift;
    }
    const delta = hit.clone().sub(d.start);
    if (!d.moved) {
      if (delta.length() < reach * 0.004) return;
      d.moved = true;
      store.checkpoint();
      if (d.copy) {
        const ids = [...d.origins.keys()];
        for (const id of ids) store.leaveCopy(id);
        if (ids.length === 1) {
          store.select(part.id);
          store.notify(t("Copied {name}", { name: part.name }));
        } else {
          store.selectMany(ids);
          store.notify(t("Copied {n} parts", { n: ids.length }));
        }
      }
    }
    const project = store.projects[store.currentId];
    const origin = d.origins.get(part.id)!;
    const proposed: Vec3 = d.lift ? [origin[0], origin[1] + delta.y, origin[2]] : [origin[0] + delta.x, origin[1], origin[2] + delta.z];
    const snapped = snapPosition(
      { ...part, position: proposed },
      visibleParts(project).filter((p) => !d.origins.has(p.id)),
      d.lift ? [1] : [0, 2],
      reach * 0.012,
      e.shiftKey ? 0 : project.grid,
    );
    // Every dragged part moves by what the one under the pointer moved, snapping included.
    const moves = [...d.origins].map(([id, from]) => [id, { position: from.map((v, i) => round(v + snapped.position[i] - origin[i])) as Vec3 }]);
    store.updateParts(Object.fromEntries(moves), { history: false });
    store.setGuides(snapped.guides);
  };

  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    if (controls) controls.enabled = true;
    useStore.getState().setGuides([]);
  };

  const edgeColor = overlapping ? palette.danger : lit ? palette.accent : palette.edge;

  return (
    <group position={part.position} rotation={[part.rotation[0] * RAD, part.rotation[1] * RAD, part.rotation[2] * RAD]}>
      <mesh
        geometry={geometry}
        onClick={(e) => {
          if (e.delta > 5) return;
          // A fastener spot under the pointer takes the tap, even when this part's surface is in front of it.
          if (e.intersections.some((hit) => hit.object.userData.handle)) return;
          e.stopPropagation();
          const store = useStore.getState();
          // Shift-click (or ⌘/Ctrl-click) adds a part to the selection, or takes it out again.
          if (!e.shiftKey && !(isMac ? e.metaKey : e.ctrlKey)) return store.select(part.id);
          const ids = selectedIds(store);
          store.selectMany(ids.includes(part.id) ? ids.filter((id) => id !== part.id) : [...ids, part.id]);
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        <meshStandardMaterial
          color={color}
          roughness={0.85}
          metalness={0}
          emissive={overlapping ? palette.danger : lit ? palette.accent : "#000000"}
          emissiveIntensity={overlapping ? 0.35 : lit ? 0.28 : 0}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={edgeColor} transparent opacity={lit || overlapping ? 1 : 0.55} />
      </lineSegments>
      {selected && endHint && <EndMarker part={part} end={endHint} palette={palette} />}
      {selected && rotating && ([0, 1, 2] as const).map((axis) => <RotateRing key={axis} part={part} axis={axis} palette={palette} />)}
      {selected && !rotating && !fastening && !endHint && (
        <>
          <StretchHandle part={part} axis={0} sign={-1} palette={palette} />
          <StretchHandle part={part} axis={0} sign={1} palette={palette} />
          {sheet && <StretchHandle part={part} axis={2} sign={-1} palette={palette} />}
          {sheet && <StretchHandle part={part} axis={2} sign={1} palette={palette} />}
        </>
      )}
      {selected && showDims && (
        <>
          <DimLabel position={[sheet ? length * 0.18 : 0, thickness / 2, width / 2]} text={fmt(length)} palette={palette} strong />
          {/* Width and thickness sit a little in from the ends, clear of the stretch handles. */}
          <DimLabel position={[length * 0.36, thickness / 2, 0]} text={fmt(width)} palette={palette} strong />
          <DimLabel position={[-length * 0.36, 0, width / 2]} text={fmt(thickness)} palette={palette} strong />
        </>
      )}
    </group>
  );
}

/**
 * Points out one end of the selected part while its cut is being edited: the end face
 * filled and outlined, with "Start" or "End" on it. Drawn over everything, so it shows
 * even when that end faces away or sits inside a joint.
 */
function EndMarker({ part, end, palette }: { part: Part; end: "start" | "end"; palette: Palette }) {
  const corners = useMemo(() => localVertices(part).slice(end === "start" ? 0 : 4, end === "start" ? 4 : 8), [part, end]);
  const face = useMemo(() => {
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new BufferAttribute(new Float32Array([0, 1, 2, 0, 2, 3].flatMap((i) => corners[i])), 3));
    return geometry;
  }, [corners]);
  useEffect(() => () => face.dispose(), [face]);
  const centre = [0, 1, 2].map((axis) => corners.reduce((sum, corner) => sum + corner[axis], 0) / 4) as Vec3;
  return (
    <>
      <mesh geometry={face} renderOrder={8} raycast={() => null}>
        <meshBasicMaterial color={palette.accent} transparent opacity={0.6} side={DoubleSide} depthTest={false} depthWrite={false} toneMapped={false} />
      </mesh>
      <Line points={[...corners, corners[0]]} color={palette.accent} lineWidth={3} depthTest={false} renderOrder={9} raycast={() => null} />
      <DimLabel position={centre} text={end === "start" ? t("Start") : t("End")} palette={palette} strong />
    </>
  );
}

const HANDLE_PX = 15;
/** Shortest a part can be dragged to. */
const MIN_SIZE = 10;

function handleTexture(palette: Palette): CanvasTexture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext("2d")!;
  ctx.beginPath();
  ctx.roundRect(6, 6, 52, 52, 14);
  ctx.fillStyle = "#ffffff";
  ctx.fill();
  ctx.lineWidth = 8;
  ctx.strokeStyle = palette.accent;
  ctx.stroke();
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

/** How far along the line `origin + t·dir` the pointer is: where the line passes closest to the pointer's ray. */
function alongLine(ray: Ray, origin: Vector3, dir: Vector3): number | null {
  const w = origin.clone().sub(ray.origin);
  const b = dir.dot(ray.direction);
  const denom = 1 - b * b;
  if (denom < 1e-5) return null;
  return (b * ray.direction.dot(w) - dir.dot(w)) / denom;
}

/**
 * A square on the end (or, for panels, the edge) of the selected part. Dragging
 * it stretches the part that way while the far side stays put, snapping flush
 * with other parts.
 */
function StretchHandle({ part, axis, sign, palette }: { part: Part; axis: 0 | 2; sign: 1 | -1; palette: Palette }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const viewHeight = useThree((s) => s.size.height);
  const texture = useMemo(() => handleTexture(palette), [palette]);
  useEffect(() => () => texture.dispose(), [texture]);
  const drag = useRef<{ origin: Vector3; dir: Vector3; t0: number; size: number; position: Vec3; moved: boolean } | null>(null);
  const field = axis === 0 ? "length" : "width";
  const local: Vec3 = axis === 0 ? [(sign * part.length) / 2, 0, 0] : [0, 0, (sign * part.width) / 2];
  const scale = (HANDLE_PX * 2 * Math.tan((camera.fov * RAD) / 2)) / viewHeight;

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const dir = worldAxes(part)[axis].clone().multiplyScalar(sign);
    const origin = new Vector3(...local).applyMatrix4(partMatrix(part));
    drag.current = { origin, dir, t0: alongLine(e.ray, origin, dir) ?? 0, size: part[field], position: part.position, moved: false };
    if (controls) controls.enabled = false;
  };

  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const t = alongLine(e.ray, d.origin, d.dir);
    if (t === null) return;
    const reach = camera.position.distanceTo(d.origin);
    const store = useStore.getState();
    if (!d.moved) {
      if (Math.abs(t - d.t0) < reach * 0.004) return;
      d.moved = true;
      store.checkpoint();
    }
    const project = store.projects[store.currentId];
    const pulled = snapStretch(
      d.origin.toArray() as Vec3,
      d.dir.toArray() as Vec3,
      t - d.t0,
      visibleParts(project).filter((p) => p.id !== part.id),
      reach * 0.012,
    );
    let size = d.size + pulled.distance;
    if (!pulled.snapped && project.grid > 0 && !e.shiftKey) size = Math.round(size / project.grid) * project.grid;
    size = round(Math.max(MIN_SIZE, size));
    // The far side stays where it is, so the middle moves half as far as the dragged side.
    const shift = (size - d.size) / 2;
    const position = d.position.map((v, i) => round(v + d.dir.getComponent(i) * shift)) as Vec3;
    store.updatePart(part.id, { [field]: size, position }, { history: false });
    store.setGuides(size > MIN_SIZE ? pulled.guides : []);
  };

  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    if (controls) controls.enabled = true;
    useStore.getState().setGuides([]);
  };

  return (
    <sprite
      position={local}
      scale={[scale, scale, 1]}
      renderOrder={11}
      userData={{ handle: true }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerUp}
      onClick={(e) => e.stopPropagation()}
      onPointerOver={() => (document.body.style.cursor = "grab")}
      onPointerOut={() => (document.body.style.cursor = "")}
    >
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} depthWrite={false} transparent toneMapped={false} />
    </sprite>
  );
}

/** Radius of the rotate rings on screen, whatever the zoom. */
const RING_PX = 58;
/** The rings wear the colours of the axis marker in the corner: red along the length, green through the thickness, blue across the width. */
const AXIS_COLORS = ["#d1503f", "#4d9a4a", "#3f74d1"];
const RING_POINTS: Vec3[] = Array.from({ length: 73 }, (_, i) => [Math.cos((i / 72) * Math.PI * 2), Math.sin((i / 72) * Math.PI * 2), 0]);
/** Turns a ring drawn around Z to sit around the part's own X, Y or Z axis. */
const RING_TILT: Vec3[] = [
  [0, Math.PI / 2, 0],
  [Math.PI / 2, 0, 0],
  [0, 0, 0],
];
const SHIFT_STEP = 15;

/**
 * A ring around one of the selected part's own axes. Dragging it turns the part
 * about that axis through its centre: whole degrees, or steps of 15° with Shift.
 */
function RotateRing({ part, axis, palette }: { part: Part; axis: 0 | 1 | 2; palette: Palette }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const viewHeight = useThree((s) => s.size.height);
  const ring = useRef<Group>(null);
  /** `total` reads how far the pointer has turned the ring since the drag began, in radians. */
  const drag = useRef<{ total(e: ThreeEvent<PointerEvent>): number | null; rotation: Vec3; moved: boolean } | null>(null);
  const [turned, setTurned] = useState<number | null>(null);
  const [hot, setHot] = useState(false);

  // Keep the ring the same size on screen as the camera moves.
  useFrame(() => {
    if (!ring.current) return;
    const distance = camera.position.distanceTo(new Vector3(...part.position));
    ring.current.scale.setScalar((RING_PX * 2 * distance * Math.tan((camera.fov * RAD) / 2)) / viewHeight);
  });

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const centre = new Vector3(...part.position);
    const normal = worldAxes(part)[axis].clone().normalize();
    const facing = camera.getWorldDirection(new Vector3());
    let total: (e: ThreeEvent<PointerEvent>) => number | null;
    if (Math.abs(facing.dot(normal)) > 0.3) {
      // The ring is seen as a circle: follow the pointer round it, in the ring's own plane.
      const plane = new Plane().setFromNormalAndCoplanarPoint(normal, centre);
      const from = e.ray.intersectPlane(plane, new Vector3());
      if (!from) return;
      const u = from.sub(centre).normalize();
      const v = new Vector3().crossVectors(normal, u);
      // Add up the small changes, so a turn can go past half a circle and round again.
      let last = 0;
      let sum = 0;
      total = (ev) => {
        const hit = ev.ray.intersectPlane(plane, new Vector3());
        if (!hit) return null;
        hit.sub(centre);
        let change = Math.atan2(hit.dot(v), hit.dot(u)) - last;
        if (change > Math.PI) change -= Math.PI * 2;
        if (change < -Math.PI) change += Math.PI * 2;
        last += change;
        sum += change;
        return sum;
      };
    } else {
      // The ring is seen edge-on, as a line: pulling along it rolls the part, like a thumb on a wheel.
      const grab = e.point.clone();
      const arm = grab.clone().sub(centre);
      const tangent = new Vector3().crossVectors(normal, arm).normalize();
      const plane = new Plane().setFromNormalAndCoplanarPoint(facing, grab);
      total = (ev) => {
        const hit = ev.ray.intersectPlane(plane, new Vector3());
        return hit ? hit.sub(grab).dot(tangent) / arm.length() : null;
      };
    }
    drag.current = { total, rotation: part.rotation, moved: false };
    if (controls) controls.enabled = false;
  };

  const onPointerMove = (e: ThreeEvent<PointerEvent>) => {
    const d = drag.current;
    if (!d) return;
    e.stopPropagation();
    const radians = d.total(e);
    if (radians === null) return;
    const step = e.shiftKey ? SHIFT_STEP : 1;
    const degrees = Math.round(radians / RAD / step) * step;
    const store = useStore.getState();
    if (!d.moved) {
      if (degrees === 0) return;
      d.moved = true;
      store.checkpoint();
    }
    store.updatePart(part.id, { rotation: rotateAboutOwnAxis(d.rotation, axis, degrees) }, { history: false });
    setTurned(degrees);
  };

  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    setTurned(null);
    if (controls) controls.enabled = true;
  };

  const active = hot || turned !== null;
  return (
    <>
      {turned !== null && <DimLabel position={[0, 0, 0]} text={`${turned}°`} palette={palette} strong />}
      <group ref={ring}>
      <group rotation={RING_TILT[axis]}>
        <Line points={RING_POINTS} color={AXIS_COLORS[axis]} lineWidth={active ? 3.5 : 2} depthTest={false} renderOrder={10} transparent opacity={active ? 1 : 0.8} raycast={() => null} />
        {/* A fat, unseen ring to catch the pointer. */}
        <mesh
          userData={{ handle: true }}
          renderOrder={10}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={onPointerUp}
          onClick={(e) => e.stopPropagation()}
          onPointerOver={() => {
            setHot(true);
            document.body.style.cursor = "grab";
          }}
          onPointerOut={() => {
            setHot(false);
            document.body.style.cursor = "";
          }}
        >
          <torusGeometry args={[1, 0.09, 6, 48]} />
          <meshBasicMaterial transparent opacity={0} depthTest={false} depthWrite={false} />
        </mesh>
      </group>
      </group>
    </>
  );
}

/** How much a wheel or pinch zooms: the share of the distance per unit the gesture reports. */
const WHEEL_RATE = 0.0012;
const PINCH_RATE = 0.01;
/** How quickly the camera catches up with the zoom asked for; higher is snappier. */
const ZOOM_EASE = 14;
const MIN_ZOOM_DISTANCE = 120;
const MAX_ZOOM_DISTANCE = 120000;

/**
 * Wheel and trackpad-pinch zoom. The camera controls zoom a fixed step per event,
 * and a trackpad sends dozens of events a second, so this zooms by how far the
 * gesture actually moved, eased over a few frames, towards the point under the cursor.
 */
function SmoothZoom() {
  const gl = useThree((s) => s.gl);
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update(): void } | null;
  const invalidate = useThree((s) => s.invalidate);
  const zoom = useRef({ pending: 0, anchor: new Vector3() });

  useEffect(() => {
    // Listening on the wrapper, before the event gets to the canvas, keeps it from the camera controls.
    const el = gl.domElement.parentElement;
    if (!el || !controls) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const pixels = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
      const amount = pixels * (e.ctrlKey ? PINCH_RATE : WHEEL_RATE);
      zoom.current.pending += Math.max(-0.35, Math.min(0.35, amount));
      // Zoom about the point under the cursor, at the depth the camera orbits.
      const box = gl.domElement.getBoundingClientRect();
      const pointer = new Vector2(((e.clientX - box.left) / box.width) * 2 - 1, 1 - ((e.clientY - box.top) / box.height) * 2);
      const ray = new Raycaster();
      ray.setFromCamera(pointer, camera);
      const facing = camera.getWorldDirection(new Vector3());
      const depth = new Plane().setFromNormalAndCoplanarPoint(facing, controls.target);
      if (!ray.ray.intersectPlane(depth, zoom.current.anchor)) zoom.current.anchor.copy(controls.target);
      invalidate();
    };
    el.addEventListener("wheel", onWheel, { capture: true, passive: false });
    return () => el.removeEventListener("wheel", onWheel, { capture: true });
  }, [gl, camera, controls, invalidate]);

  useFrame((_, dt) => {
    const z = zoom.current;
    if (!controls || Math.abs(z.pending) < 1e-4) return;
    const step = z.pending * (1 - Math.exp(-Math.min(dt, 0.05) * ZOOM_EASE));
    z.pending -= step;
    const factor = Math.exp(step);
    const distance = camera.position.distanceTo(controls.target) * factor;
    if (distance < MIN_ZOOM_DISTANCE || distance > MAX_ZOOM_DISTANCE) {
      z.pending = 0;
      return;
    }
    camera.position.sub(z.anchor).multiplyScalar(factor).add(z.anchor);
    controls.target.sub(z.anchor).multiplyScalar(factor).add(z.anchor);
    controls.update();
    invalidate();
  });

  return null;
}

const LABEL_SCALE = 3;

/** Draws a small pill with the text into a texture; sprites keep it facing the camera. */
function labelTexture(text: string, strong: boolean, palette: Palette): CanvasTexture {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `600 ${11 * LABEL_SCALE}px "Geist Variable", ui-sans-serif, system-ui, sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + 14 * LABEL_SCALE;
  const h = 19 * LABEL_SCALE;
  canvas.width = w;
  canvas.height = h;
  const inset = LABEL_SCALE;
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - 2 * inset, h - 2 * inset, 4 * LABEL_SCALE);
  ctx.fillStyle = strong ? palette.accent : palette.panel;
  ctx.fill();
  ctx.lineWidth = LABEL_SCALE;
  ctx.strokeStyle = palette.accent;
  ctx.stroke();
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = strong ? palette.accentInk : palette.accent;
  ctx.fillText(text, w / 2, h / 2 + LABEL_SCALE * 0.5);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.generateMipmaps = false;
  return texture;
}

/** A dimension label that stays the same size on screen however far you zoom. */
function DimLabel({ position, text, strong = false, palette }: { position: Vec3; text: string; strong?: boolean; palette: Palette }) {
  const viewHeight = useThree((s) => s.size.height);
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const texture = useMemo(() => labelTexture(text, strong, palette), [text, strong, palette]);
  useEffect(() => () => texture.dispose(), [texture]);
  // With size attenuation off a sprite is drawn as if one unit from the camera.
  const perPixel = (2 * Math.tan((camera.fov * RAD) / 2)) / viewHeight / LABEL_SCALE;
  return (
    <sprite position={position} scale={[texture.image.width * perPixel, texture.image.height * perPixel, 1]} renderOrder={10} raycast={() => null}>
      <spriteMaterial map={texture} sizeAttenuation={false} depthTest={false} depthWrite={false} transparent toneMapped={false} />
    </sprite>
  );
}

/** Overall length, depth and height drawn along the edges of the project's bounding box. */
function OverallDimensions({ parts, palette }: { parts: Part[]; palette: Palette }) {
  const bounds = useMemo(() => projectBounds(parts), [parts]);
  if (!bounds) return null;
  const { min, max } = bounds;
  const size = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
  const gap = Math.max(60, Math.max(...size) * 0.06);
  const lines: { from: Vec3; to: Vec3; value: number }[] = [
    { from: [min[0], min[1], max[2] + gap], to: [max[0], min[1], max[2] + gap], value: size[0] },
    { from: [max[0] + gap, min[1], min[2]], to: [max[0] + gap, min[1], max[2]], value: size[2] },
    { from: [min[0] - gap, min[1], max[2] + gap], to: [min[0] - gap, max[1], max[2] + gap], value: size[1] },
  ];
  return (
    <>
      {lines.map(({ from, to, value }, i) => (
        <group key={i}>
          <Line points={[from, to]} color={palette.accent} lineWidth={1.5} />
          <DimLabel position={[(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2]} text={fmt(value)} palette={palette} />
        </group>
      ))}
    </>
  );
}

/** Frames the whole project whenever `fitKey` changes (project switch or the Fit button). */
function CameraRig({ fitKey }: { fitKey: string }) {
  const camera = useThree((s) => s.camera) as PerspectiveCamera;
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update(): void } | null;
  const invalidate = useThree((s) => s.invalidate);

  useEffect(() => {
    if (!controls) return;
    const state = useStore.getState();
    const bounds = projectBounds(state.projects[state.currentId].parts);
    const centre = new Vector3(0, 300, 0);
    let radius = 900;
    if (bounds) {
      const lo = new Vector3(...bounds.min);
      const hi = new Vector3(...bounds.max);
      centre.addVectors(lo, hi).multiplyScalar(0.5);
      radius = Math.max(250, hi.distanceTo(lo) / 2);
    }
    const vertical = (camera.fov * RAD) / 2;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    const distance = (radius / Math.sin(Math.min(vertical, horizontal))) * 1.08;
    const direction = camera.position.clone().sub(controls.target);
    if (direction.lengthSq() < 1) direction.set(1, 0.7, 1.2);
    direction.normalize();
    controls.target.copy(centre);
    camera.position.copy(centre).addScaledVector(direction, distance);
    camera.updateProjectionMatrix();
    controls.update();
    invalidate();
  }, [fitKey, controls, camera, invalidate]);

  return null;
}
