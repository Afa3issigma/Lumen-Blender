import { Box3, Matrix4, Vector3, Quaternion } from "three";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import type { Doc, SceneObject, Vec3 } from "./types";

export function bounds(doc: Doc, o: SceneObject) {
  if (!o.geometryId) throw Error("Select a mesh.");
  const mesh = evaluateMesh(o, doc),
    box = new Box3(),
    local = new Box3(),
    m = new Matrix4().fromArray(objectMatrixElements(o, doc)),
    p = new Vector3();
  for (let i = 0; i < mesh.pos.length; i += 3) {
    p.fromArray(mesh.pos, i);
    local.expandByPoint(p);
    box.expandByPoint(p.applyMatrix4(m));
  }
  if (box.isEmpty()) throw Error("The selected mesh has no geometry.");
  const size = local.getSize(new Vector3()).multiply(new Vector3().setFromMatrixScale(m));
  return { box, size: size.toArray() };
}
export function resizeAxis(doc: Doc, o: SceneObject, axis: number, value: number, uniform: boolean) {
  const old = bounds(doc, o).size[axis];
  if (o.locked || !old || value <= 0 || !Number.isFinite(value))
    throw Error("Enter a positive size on an unlocked, non-flat axis.");
  o.scale = o.scale.map((x, i) => (i === axis || uniform ? (x * value) / old : x)) as Vec3;
}
export function translateWorld(doc: Doc, o: SceneObject, delta: Vector3) {
  if (o.locked) throw Error("Unlock the object first.");
  const parent = doc.objects.find((x) => x.id === o.parentId);
  if (parent) {
    const m = new Matrix4().fromArray(objectMatrixElements(parent, doc));
    if (Math.abs(m.determinant()) < 1e-12) throw Error("Parent scale cannot be zero.");
    m.invert();
    delta.applyMatrix4(m).sub(new Vector3().setFromMatrixPosition(m));
  }
  o.position = delta.add(new Vector3(...o.position)).toArray();
}
export function align(doc: Doc, o: SceneObject, axis: number, edge: number, target?: SceneObject, offset = 0) {
  const anchor = (b: Box3) =>
    edge < 0
      ? b.min.getComponent(axis)
      : edge > 0
        ? b.max.getComponent(axis)
        : b.getCenter(new Vector3()).getComponent(axis);
  const dest = target ? anchor(bounds(doc, target).box) : doc.cursor[axis];
  translateWorld(doc, o, new Vector3().setComponent(axis, dest + offset - anchor(bounds(doc, o).box)));
}
export function orbitShot(
  cam: { position: Vector3; quaternion: Quaternion; lookAt: (target: Vector3) => void },
  pivot: Vec3,
  t: number,
) {
  const center = new Vector3(...pivot);
  cam.position.sub(center);
  if (Math.hypot(cam.position.x, cam.position.z) < 1e-6) throw Error("Move the camera away from the orbit axis.");
  cam.position.applyAxisAngle(new Vector3(0, 1, 0), t * 2 * Math.PI).add(center);
  cam.lookAt(center);
}
