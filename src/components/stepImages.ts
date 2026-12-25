import * as THREE from "three";
import type { Project } from "../types";
import { buildEdgeData, buildMeshData, partMatrix, projectBounds } from "../lib/geometry";
import type { PlanStep } from "../lib/plan";

const WIDTH = 640;
const HEIGHT = 440;
const NEW_PART = "#3b7be0";
const NEW_EDGE = "#173a7a";
const OLD_EDGE = "#4a3f33";

/**
 * One picture per assembly step: what is built so far in wood colours, the
 * part being added in blue, always from the same corner so the build stays
 * put from one step to the next. Returns step key → PNG data URL.
 */
export function renderStepImages(project: Project, steps: PlanStep[]): Map<string, string> {
  const images = new Map<string, string>();
  const bounds = projectBounds(project.parts);
  if (!bounds || steps.length === 0) return images;

  const canvas = document.createElement("canvas");
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
  } catch {
    return images;
  }
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.add(new THREE.AmbientLight(0xffffff, 1.5));
  const key = new THREE.DirectionalLight(0xffffff, 1.9);
  key.position.set(2500, 5000, 2000);
  const fill = new THREE.DirectionalLight(0xffffff, 0.7);
  fill.position.set(-3000, 2000, -2500);
  scene.add(key, fill);

  const colors = new Map(project.stock.map((s) => [s.id, s.color]));
  const models = project.parts.map((part) => {
    const data = buildMeshData(part);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
    const material = new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
    const edgeGeometry = new THREE.BufferGeometry();
    edgeGeometry.setAttribute("position", new THREE.BufferAttribute(buildEdgeData(part), 3));
    const edgeMaterial = new THREE.LineBasicMaterial({ transparent: true });
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geometry, material), new THREE.LineSegments(edgeGeometry, edgeMaterial));
    group.applyMatrix4(partMatrix(part));
    scene.add(group);
    return { id: part.id, wood: colors.get(part.stockId) ?? "#d2a56c", group, geometry, material, edgeGeometry, edgeMaterial };
  });

  // Frame the finished build once, looking down at one corner.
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
  const scale = Math.max(halfW / (WIDTH / 2), halfH / (HEIGHT / 2)) * 1.12;
  camera.left = (-WIDTH / 2) * scale;
  camera.right = (WIDTH / 2) * scale;
  camera.top = (HEIGHT / 2) * scale;
  camera.bottom = (-HEIGHT / 2) * scale;
  camera.updateProjectionMatrix();

  for (const step of steps) {
    const placed = new Set(step.placed);
    for (const model of models) {
      const added = model.id === step.part.id;
      model.group.visible = added || placed.has(model.id);
      model.material.color.set(added ? NEW_PART : model.wood);
      model.edgeMaterial.color.set(added ? NEW_EDGE : OLD_EDGE);
      model.edgeMaterial.opacity = added ? 1 : 0.55;
    }
    renderer.render(scene, camera);
    images.set(step.key, canvas.toDataURL("image/png"));
  }

  for (const model of models) {
    model.geometry.dispose();
    model.material.dispose();
    model.edgeGeometry.dispose();
    model.edgeMaterial.dispose();
  }
  renderer.dispose();
  renderer.forceContextLoss();
  return images;
}
