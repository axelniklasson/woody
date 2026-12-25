import { useEffect, useMemo, useRef } from "react";
import { Canvas, useThree, type ThreeEvent } from "@react-three/fiber";
import { GizmoHelper, GizmoViewport, Grid, Line, OrbitControls } from "@react-three/drei";
import { BufferAttribute, BufferGeometry, CanvasTexture, LinearFilter, Plane, SRGBColorSpace, Vector3, type PerspectiveCamera } from "three";
import type { Part, Vec3 } from "../types";
import { buildEdgeData, buildMeshData, projectBounds, round } from "../lib/geometry";
import { findOverlaps } from "../lib/collide";
import { snapPosition } from "../lib/snap";
import { useProject, useStore } from "../store";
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

const LIGHT: Palette = { accent: "#2563c9", accentInk: "#ffffff", panel: "#fbf8f2", danger: "#c8372d", edge: "#4a3a28", grid: "#d9cfbd", gridStrong: "#bcae96" };
const DARK: Palette = { accent: "#78aaff", accentInk: "#10203c", panel: "#24211d", danger: "#ff6b5e", edge: "#1a140d", grid: "#39342d", gridStrong: "#544c41" };

export function Viewport() {
  const project = useProject();
  const selectedId = useStore((s) => s.selectedId);
  const moveMode = useStore((s) => s.moveMode);
  const setMoveMode = useStore((s) => s.setMoveMode);
  const select = useStore((s) => s.select);
  const fitTick = useStore((s) => s.fitTick);
  const requestFit = useStore((s) => s.requestFit);
  const showDims = useStore((s) => s.showDims);
  const toggleDims = useStore((s) => s.toggleDims);
  const dark = useMediaQuery("(prefers-color-scheme: dark)");
  const narrow = useMediaQuery("(max-width: 899px)");
  const palette = dark ? DARK : LIGHT;

  const overlaps = useMemo(() => findOverlaps(project.parts), [project.parts]);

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
        {project.parts.map((part) => (
          <PartMesh
            key={part.id}
            part={part}
            color={project.stock.find((s) => s.id === part.stockId)?.color ?? "#d2a56c"}
            selected={part.id === selectedId}
            overlapping={overlaps.has(part.id)}
            showDims={showDims}
            palette={palette}
          />
        ))}
        {showDims && <OverallDimensions parts={project.parts} palette={palette} />}
        <OrbitControls makeDefault enableDamping={false} maxPolarAngle={Math.PI * 0.95} zoomToCursor />
        <CameraRig fitKey={`${project.id}:${fitTick}`} />
        <GizmoHelper alignment={narrow ? "top-right" : "bottom-right"} margin={narrow ? [40, 44] : [56, 56]}>
          <GizmoViewport scale={narrow ? 26 : 40} axisColors={["#d1503f", "#4d9a4a", "#3f74d1"]} labelColor="#ffffff" />
        </GizmoHelper>
      </Canvas>

      <div className="viewport-tools">
        <div className="segmented" role="group" aria-label="Drag direction" data-tour="drag-mode">
          <button className={moveMode === "floor" ? "on" : ""} onClick={() => setMoveMode("floor")} title="Drag the selected part along the floor">
            <Icon name="floor" />
            <span>Slide</span>
          </button>
          <button className={moveMode === "height" ? "on" : ""} onClick={() => setMoveMode("height")} title="Drag the selected part up and down">
            <Icon name="height" />
            <span>Lift</span>
          </button>
        </div>
        <button className="tool-btn" onClick={requestFit} title="Fit the whole project in view">
          <Icon name="fit" />
        </button>
        <button className={`tool-btn ${showDims ? "on" : ""}`} onClick={toggleDims} title="Show dimensions" aria-pressed={showDims}>
          <Icon name="ruler" />
        </button>
      </div>

      {overlaps.size > 0 && (
        <div className="viewport-warning" role="status">
          <Icon name="alert" />
          {overlaps.size} parts overlap
        </div>
      )}
      {project.parts.length === 0 && (
        <div className="viewport-empty">
          <strong>Nothing here yet</strong>
          <span>Add a board or start from a template.</span>
        </div>
      )}
      {project.parts.length > 0 && !selectedId && <div className="viewport-hint">Tap a part to select it, then drag to move</div>}
    </div>
  );
}

interface PartMeshProps {
  part: Part;
  color: string;
  selected: boolean;
  overlapping: boolean;
  showDims: boolean;
  palette: Palette;
}

function PartMesh({ part, color, selected, overlapping, showDims, palette }: PartMeshProps) {
  const camera = useThree((s) => s.camera);
  const controls = useThree((s) => s.controls) as { enabled: boolean } | null;
  const drag = useRef<{ plane: Plane; start: Vector3; origin: Vec3; lift: boolean; moved: boolean } | null>(null);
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

  const onPointerDown = (e: ThreeEvent<PointerEvent>) => {
    if (!selected || e.button !== 0) return;
    e.stopPropagation();
    (e.target as Element).setPointerCapture(e.pointerId);
    const lift = useStore.getState().moveMode === "height";
    const normal = UP.clone();
    if (lift) {
      // A vertical plane facing the camera, so vertical pointer motion maps to height.
      camera.getWorldDirection(normal);
      normal.y = 0;
      if (normal.lengthSq() < 1e-6) normal.set(0, 0, 1);
      normal.normalize();
    }
    drag.current = {
      plane: new Plane().setFromNormalAndCoplanarPoint(normal, e.point),
      start: e.point.clone(),
      origin: part.position,
      lift,
      moved: false,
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
    const delta = hit.clone().sub(d.start);
    const store = useStore.getState();
    if (!d.moved) {
      if (delta.length() < reach * 0.004) return;
      d.moved = true;
      store.checkpoint();
    }
    const project = store.projects[store.currentId];
    const proposed: Vec3 = d.lift
      ? [d.origin[0], d.origin[1] + delta.y, d.origin[2]]
      : [d.origin[0] + delta.x, d.origin[1], d.origin[2] + delta.z];
    const snapped = snapPosition(
      { ...part, position: proposed },
      project.parts.filter((p) => p.id !== part.id),
      d.lift ? [1] : [0, 2],
      reach * 0.012,
      e.altKey ? 0 : project.grid,
    );
    store.updatePart(part.id, { position: snapped.position.map((v) => round(v)) as Vec3 }, { history: false });
  };

  const onPointerUp = (e: ThreeEvent<PointerEvent>) => {
    if (!drag.current) return;
    e.stopPropagation();
    (e.target as Element).releasePointerCapture(e.pointerId);
    drag.current = null;
    if (controls) controls.enabled = true;
  };

  const edgeColor = overlapping ? palette.danger : selected ? palette.accent : palette.edge;

  return (
    <group position={part.position} rotation={[part.rotation[0] * RAD, part.rotation[1] * RAD, part.rotation[2] * RAD]}>
      <mesh
        geometry={geometry}
        onClick={(e) => {
          if (e.delta > 5) return;
          e.stopPropagation();
          useStore.getState().select(part.id);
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
          emissive={overlapping ? palette.danger : selected ? palette.accent : "#000000"}
          emissiveIntensity={overlapping ? 0.35 : selected ? 0.28 : 0}
          polygonOffset
          polygonOffsetFactor={1}
          polygonOffsetUnits={1}
        />
      </mesh>
      <lineSegments geometry={edges} raycast={() => null}>
        <lineBasicMaterial color={edgeColor} transparent opacity={selected || overlapping ? 1 : 0.55} />
      </lineSegments>
      {selected && showDims && (
        <>
          <DimLabel position={[0, thickness / 2, width / 2]} text={fmt(length)} palette={palette} strong />
          <DimLabel position={[length / 2, thickness / 2, 0]} text={fmt(width)} palette={palette} strong />
          <DimLabel position={[-length / 2, 0, width / 2]} text={fmt(thickness)} palette={palette} strong />
        </>
      )}
    </group>
  );
}

const LABEL_SCALE = 3;

/** Draws a small pill with the text into a texture; sprites keep it facing the camera. */
function labelTexture(text: string, strong: boolean, palette: Palette): CanvasTexture {
  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d")!;
  const font = `600 ${11 * LABEL_SCALE}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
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
