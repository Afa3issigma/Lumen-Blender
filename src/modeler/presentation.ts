import { Box3, Euler, Matrix4, Vector3 } from "three";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import { ancestors } from "./hierarchy";
import { makeMaterial } from "./materials";
import { defaults, frameDoc, type RenderOptions } from "./studioCore";
import { uid, type Doc, type SceneObject, type Vec3 } from "./types";

export const angles: Record<string, Vec3> = {
  "Three-quarter": [1, 0.62, 1.45],
  Front: [0, 0.05, 1],
  Side: [1, 0.05, 0],
  Overhead: [0, 1, 0.001],
};

export function subject(doc: Doc, frame: number, ids?: string[]) {
  const world = frameDoc(doc, frame);
  const objects = new Map(world.objects.map((o) => [o.id, o]));
  const box = new Box3(),
    point = new Vector3();
  const selected = ids && new Set(ids);
  for (const o of world.objects) {
    if (
      !o.geometryId ||
      !o.visible ||
      (selected && !selected.has(o.id)) ||
      ancestors(o, objects).some((p) => !p.visible)
    )
      continue;
    const matrix = new Matrix4().fromArray(objectMatrixElements(o, world));
    const { pos } = evaluateMesh(o, world, { frame });
    for (let i = 0; i < pos.length; i += 3) box.expandByPoint(point.fromArray(pos, i).applyMatrix4(matrix));
  }
  if (box.isEmpty()) throw Error("Choose a visible mesh to frame.");
  const center = box.getCenter(new Vector3());
  const radius = Math.max(0.05, box.getSize(new Vector3()).length() / 2);
  return { center, radius, floor: box.min.y, size:box.getSize(new Vector3()) };
}

function item(kind: SceneObject["kind"], name: string): SceneObject {
  return {
    id: uid("obj"),
    kind,
    name,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    parentId: null,
    keyframes: [],
    modifiers: [],
    smooth: true,
  };
}

export function frameShot(doc: Doc, frame: number, angle: string, ids?: string[]) {
  if (!Object.hasOwn(angles, angle)) throw Error("Unknown camera angle.");
  const config = { ...defaults, ...doc.settings.studio };
  const { center, radius } = subject(doc, frame, ids);
  const fov = 36;
  const half = Math.tan((fov * Math.PI) / 360) * Math.min(1, config.width / config.height);
  const distance = (radius * 1.12) / Math.sin(Math.atan(half));
  if (!Number.isFinite(distance) || distance <= radius || distance + radius >= 10000)
    throw Error("Check the output dimensions or reduce the subject size.");
  let camera = doc.objects.find((o) => o.kind === "camera" && o.metadata?.lumenShot === true);
  if (camera && (camera.locked || camera.parentId || camera.keyframes.length || camera.otherClips?.length))
    throw Error("Unlock and unparent the Studio camera and clear its animation before reframing.");
  if (!camera) {
    camera = item("camera", "Studio Camera");
    camera.metadata = { lumenShot: true };
    doc.objects.push(camera);
  }
  const position = new Vector3(...angles[angle]).setLength(distance).add(center);
  const rot = new Euler().setFromRotationMatrix(new Matrix4().lookAt(position, center, new Vector3(0, 1, 0)));
  camera.position = position.toArray();
  camera.rotation = [rot.x, rot.y, rot.z];
  camera.fov = fov;
  camera.focus = distance;
  camera.visible = true;
  doc.cursor = center.toArray();
  doc.settings.studio = { ...config, camera: camera.id, orthographic: false };
  return camera.id;
}

// A render-only cyclorama keeps the backdrop out of exports and undo history.
export function withSweep(doc: Doc, config: RenderOptions, camera: SceneObject, frame: number): Doc {
  const { center, radius: r, floor } = subject(doc, frame);
  const world = frameDoc(doc, frame);
  const shot = world.objects.find((o) => o.id === camera.id)!;
  const direction = new Vector3()
    .setFromMatrixPosition(new Matrix4().fromArray(objectMatrixElements(shot, world)))
    .sub(center);
  const sweep = item("mesh", "Studio sweep");
  sweep.position = [center.x, floor - r * 0.001, center.z];
  sweep.rotation[1] = Math.atan2(direction.x, direction.z);
  const pos: number[] = [],
    faces: number[][] = [];
  function strip(z: number, y: number) {
    const i = pos.length / 3;
    pos.push(-12 * r, y * r, z * r, 12 * r, y * r, z * r);
    if (i) faces.push([i - 2, i - 1, i + 1, i]);
  }
  strip(12, 0);
  for (let i = 0; i <= 32; i++) {
    const a = (i * Math.PI) / 64;
    strip(-1.4 - Math.sin(a), 1 - Math.cos(a));
  }
  strip(-2.4, 12);
  const mat = makeMaterial("Sweep", { color: config.sweepColor, roughness: 0.85, metalness: 0, useNodes: false });
  sweep.materialId = mat.id;
  sweep.geometryId = uid("geo");
  return {
    ...doc,
    objects: [...doc.objects, sweep],
    materials: [...doc.materials, mat],
    geometries: { ...doc.geometries, [sweep.geometryId]: { rev: 1, mesh: { pos, faces } } },
  };
}
