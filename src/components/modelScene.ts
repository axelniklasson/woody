import * as THREE from "three";
import type { Part, Vec3 } from "../types";
import { buildEdgeData, buildMeshData, partMatrix, projectBounds } from "../lib/geometry";

/** A set of parts drawn off screen, for pictures: the plan's steps and the share picture. */
export interface ModelScene {
  canvas: HTMLCanvasElement;
  /** One per part, to hide or recolour before a `render`. */
  models: { id: string; wood: string; group: THREE.Group; material: THREE.MeshStandardMaterial; edgeMaterial: THREE.LineBasicMaterial }[];
  /** Where a point in the model lands in the picture, in CSS pixels from the top left. */
  locate(point: Vec3): [number, number];
  render(): void;
  dispose(): void;
}

interface Options {
  /** Device pixels per picture pixel; 2 gives a picture that stays sharp on a phone. */
  pixelRatio?: number;
  /** How much air to leave around the model: 1.12 leaves 12 %. */
  margin?: number;
}

/**
 * Sets up the parts, lights and a camera looking down at one corner, framed so the
 * whole model fits. Returns null when there is nothing to draw or no WebGL.
 */
export function openModelScene(parts: Part[], colors: Map<string, string>, width: number, height: number, options: Options = {}): ModelScene | null {
  const bounds = projectBounds(parts);
  if (!bounds) return null;

  const canvas = document.createElement("canvas");
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return null;
  }
  renderer.setPixelRatio(options.pixelRatio ?? 1);
  renderer.setSize(width, height, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(2500, 5000, 2000);
  const fill = new THREE.DirectionalLight(0xffffff, 0.7);
  fill.position.set(-3000, 2000, -2500);
  scene.add(key, fill);

  const models = parts.map((part) => {
    const data = buildMeshData(part);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
    const wood = colors.get(part.stockId) ?? "#d2a56c";
    const material = new THREE.MeshStandardMaterial({ color: wood, roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute("position", new THREE.BufferAttribute(buildEdgeData(part), 3));
    const edgeMaterial = new THREE.LineBasicMaterial({ transparent: true });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, material), new THREE.LineSegments(edgeGeometry, edgeMaterial));
    group.applyMatrix4(partMatrix(part));
    scene.add(group);
    return { id: part.id, wood, group, geometry, material, edgeGeometry, edgeMaterial };
  });

  // Frame the whole model once, looking down at one corner.
  const centre = new THREE.Vector3(...bounds.min).add(new THREE.Vector3(...bounds.max)).multiplyScalar(0.5);
  const radius = Math.max(1, new THREE.Vector3(...bounds.max).distanceTo(new THREE.Vector3(...bounds.min)) / 2);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, radius * 8);
  camera.position.copy(centre).addScaledVector(new THREE.Vector3(1.1, 0.8, 1.45).normalize(), radius * 4);
  camera.lookAt(centre);
  camera.updateMatrixWorld();
  let halfW = 0;
  let halfH = 0;
  for (const x of [bounds.min[0], bounds.max[0]]) {
    for (const y of [bounds.min[1], bounds.max[1]]) {
      for (const z of [bounds.min[2], bounds.max[2]]) {
        const p = new THREE.Vector3(x, y, z).applyMatrix4(camera.matrixWorldInverse);
        halfW = Math.max(halfW, Math.abs(p.x));
        halfH = Math.max(halfH, Math.abs(p.y));
      }
    }
  }
  const scale = Math.max(halfW / (width / 2), halfH / (height / 2)) * (options.margin ?? 1.12);
  camera.left = (-width / 2) * scale;
  camera.right = (width / 2) * scale;
  camera.top = (height / 2) * scale;
  camera.bottom = (-height / 2) * scale;
  camera.updateProjectionMatrix();

  return {
    canvas,
    models,
    locate: (point) => {
      const p = new THREE.Vector3(...point).project(camera);
      return [((p.x + 1) / 2) * width, ((1 - p.y) / 2) * height];
    },
    render: () => renderer.render(scene, camera),
    dispose: () => {
      for (const model of models) {
        model.geometry.dispose();
        model.material.dispose();
        model.edgeGeometry.dispose();
        model.edgeMaterial.dispose();
      }
      renderer.dispose();
      renderer.forceContextLoss();
    },
  };
}
