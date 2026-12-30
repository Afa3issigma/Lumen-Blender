import { Matrix4, Vector3, Quaternion, Euler } from "three";
import { ancestors } from "./hierarchy";
import { objectMatrixElements } from "./evaluate";
import { uid, type Doc, type SceneObject, type Vec3 } from "./types";

const matrix = (o: SceneObject, d: Doc) => new Matrix4().fromArray(objectMatrixElements(o, d));
function invert(m: Matrix4) {
  if (Math.abs(m.determinant()) < 1e-12) throw Error("A transform has zero scale.");
  return m.invert();
}
function staticOnly(o: SceneObject) {
  if (o.locked || o.skin || o.jointBinding || o.armatureId || o.cache || o.keyframes.length || o.otherClips?.length)
    throw Error("Use an unlocked static object.");
}
export function reparent(d: Doc, o: SceneObject, parentId: string | null, keep = true) {
  const byId = new Map(d.objects.map((x) => [x.id, x]));
  const p = parentId ? byId.get(parentId) : null;
  if (parentId && !p) throw Error("Missing parent.");
  ancestors({ ...o, parentId }, byId);
  if (o.locked) throw Error("Unlock this object first.");
  if (keep) {
    staticOnly(o);
    const m = matrix(o, d);
    if (p) m.premultiply(invert(matrix(p, d)));
    const t = new Vector3(),
      s = new Vector3(),
      q = new Quaternion();
    m.decompose(t, q, s);
    const rebuilt = new Matrix4().compose(t, q, s);
    if (rebuilt.elements.some((x, i) => !Number.isFinite(x) || Math.abs(x - m.elements[i]) > 1e-6))
      throw Error("Parent scale would shear this object. Use local transforms.");
    o.position = t.toArray();
    o.scale = s.toArray();
    const e = new Euler().setFromQuaternion(q);
    o.rotation = [e.x, e.y, e.z];
  }
  o.parentId = parentId;
}
export function setOrigin(d: Doc, o: SceneObject, world: Vec3) {
  staticOnly(o);
  const geo = o.geometryId && d.geometries[o.geometryId];
  if (
    !geo ||
    geo.detail ||
    geo.layers?.length ||
    o.modifiers.length ||
    o.shapes?.length ||
    d.objects.some((x) => x.parentId === o.id)
  )
    throw Error("Choose a static mesh without children, layers, shapes or modifiers.");
  const shift = new Vector3(...world).applyMatrix4(invert(matrix(o, d)));
  const mesh = structuredClone(geo.mesh);
  for (let i = 0; i < mesh.pos.length; i++) mesh.pos[i] -= shift.getComponent(i % 3);
  o.position = shift.applyMatrix4(new Matrix4().fromArray(objectMatrixElements(o))).toArray();
  if (d.objects.some((x) => x !== o && x.geometryId === o.geometryId)) o.geometryId = uid("geo");
  d.geometries[o.geometryId!] = { mesh, rev: geo.rev + 1 };
  o.primitive = null;
}
