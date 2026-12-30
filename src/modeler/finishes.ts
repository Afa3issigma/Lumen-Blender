import type { BufferGeometry } from "three";
import type { SceneObject, Doc } from "./types";
import type { PolyMesh } from "./mesh";

export function assignFaces(doc: Doc, o: SceneObject, faces: number[], id?: string) {
  const mesh = o.geometryId && doc.geometries[o.geometryId]?.mesh;
  if (!mesh || o.locked || !Array.isArray(faces) || !faces.length) throw Error("Select faces on an unlocked mesh.");
  if (id && !doc.materials.some((m) => m.id === id)) throw Error("Choose an existing material.");
  const slots = { ...o.faceMaterials };
  for (const i of faces) {
    if (!Number.isInteger(i) || !mesh.faces[i]) throw Error("Invalid face index.");
    if (!id || id === o.materialId) delete slots[i];
    else slots[i] = id;
  }
  o.faceMaterials = Object.keys(slots).length ? slots : undefined;
  checkSlots(o);
}
export function checkSlots(o: SceneObject) {
  if (
    o.faceMaterials &&
    o.modifiers.some((m) => m.enabled && !["shrinkwrap", "smooth", "deform", "displace"].includes(m.type))
  )
    throw Error("Apply topology modifiers before assigning faces, or clear face finishes first.");
}
export function slotIds(o: SceneObject) {
  return [...new Set([o.materialId ?? "", ...Object.values(o.faceMaterials ?? {})])];
}
export function setGroups(g: BufferGeometry, mesh: PolyMesh, o: SceneObject) {
  g.clearGroups();
  const ids = slotIds(o);
  if (!o.faceMaterials) return ids;
  const slots = new Map(ids.map((id, i) => [id, i]));
  let start = 0;
  mesh.faces.forEach((f, i) => {
    const count = (f.length - 2) * 3,
      slot = slots.get(o.faceMaterials![i]) ?? 0;
    const prev = g.groups.at(-1);
    if (prev?.materialIndex === slot) prev.count += count;
    else g.addGroup(start, count, slot);
    start += count;
  });
  return ids;
}
