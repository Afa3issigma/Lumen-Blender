import { Matrix4 } from "three";
import { objectMatrixElements } from "./evaluate";
import { ancestors } from "./hierarchy";
import { edgeKey, transformMesh, validateMesh, type PolyMesh } from "./mesh";
import { uid, type Doc, type SceneObject } from "./types";

// Assemble in active-object space. Never overwrite geometry used by linked copies.
export function mergeMeshes(doc: Doc, ids: string[], active: string | null) {
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const selected = new Set(ids);
  const parts = doc.objects.filter((o) => selected.has(o.id));
  if (parts.length < 2 || parts.some((o) => o.kind !== "mesh" || !o.geometryId))
    throw Error("Select two or more meshes only.");
  const host = parts.find((o) => o.id === active) ?? parts[0];
  const drop = new Set(parts.filter((o) => o !== host).map((o) => o.id));
  for (const o of doc.objects) {
    if (drop.has(o.id)) continue;
    if (
      drop.has(o.parentId ?? "") ||
      o.modifiers.some((m) => drop.has(m.targetId ?? "")) ||
      o.jointBinding?.joints.some((j) => drop.has(j)) ||
      drop.has(o.body?.tether ?? "")
    )
      throw Error(o.name + " depends on a mesh being removed. Reparent or detach it first.");
  }
  const world = (o: SceneObject) => new Matrix4().fromArray(objectMatrixElements(o, doc));
  const inverse = world(host);
  if (Math.abs(inverse.determinant()) < 1e-12) throw Error("Cannot merge a zero-scale mesh.");
  inverse.invert();
  const mesh: PolyMesh = { pos: [], faces: [], uvs: [], mask: [], seams: [] };
  const groups:Record<string,number[]>=Object.create(null);
  const slots: Record<number, string> = {};
  const base = host.materialId ?? doc.materials[0]?.id;
  let hasUV = false,
    hasMask = false;
  for (const o of [host, ...parts.filter((o) => o !== host)]) {
    const asset = doc.geometries[o.geometryId!];
    const chain = [o, ...ancestors(o, byId)];
    if (o.locked || chain.some((p) => !p.visible)) throw Error("Show and unlock " + o.name + " first.");
    if (
      !asset ||
      asset.detail ||
      asset.layers?.length ||
      o.shapes?.length ||
      o.cache ||
      o.body ||
      o.skin ||
      o.jointBinding ||
      o.armatureId ||
      o.modifiers.length ||
      chain.some((p) => p.keyframes.length || p.otherClips?.some((c) => c.keys.length))
    )
      throw Error(
        o.name +
          " needs a static mesh. Apply modifiers and resolve animation, rigging, physics or sculpt layers before merging.",
      );
    if (o !== host && o.metadata && Object.keys(o.metadata).some((key) => key !== "name"))
      throw Error(o.name + " has custom metadata. Keep it separate to preserve it.");
    const matrix = inverse.clone().multiply(world(o)),
      det = matrix.determinant();
    if (Math.abs(det) < 1e-12) throw Error(o.name + " has zero scale.");
    const offset = mesh.pos.length / 3;
    if (offset + asset.mesh.pos.length / 3 > 400000) throw Error("Merged mesh exceeds 400,000 vertices.");
    for(const [key,vertices] of Object.entries(o.vertexGroups??{})){const ids=groups[key]??=[];for(const v of vertices)ids.push(v+offset)}
    const part = transformMesh(asset.mesh, matrix.elements);
    for (const n of part.pos) mesh.pos.push(n);
    for (const seam of part.seams ?? []) {
      const [a, b] = seam.split(":").map(Number);
      mesh.seams!.push(edgeKey(a + offset, b + offset));
    }
    hasMask ||= !!part.mask;
    for (let i = 0; i < part.pos.length / 3; i++) mesh.mask!.push(part.mask?.[i] ?? 0);
    hasUV ||= !!part.uvs;
    part.faces.forEach((face, i) => {
      const mat = o.faceMaterials?.[i] ?? o.materialId ?? doc.materials[0]?.id;
      if (mat && mat !== base) slots[mesh.faces.length] = mat;
      const indices = face.map((v) => v + offset);
      const uv = part.uvs?.[i]?.slice() ?? face.map(() => [0, 0]);
      if (det < 0) {
        indices.reverse();
        uv.reverse();
      }
      mesh.faces.push(indices);
      mesh.uvs!.push(uv);
    });
  }
  if (!hasUV) delete mesh.uvs;
  if (!hasMask) delete mesh.mask;
  if (!mesh.seams!.length) delete mesh.seams;
  const error = validateMesh(mesh);
  if (error) throw Error(error);
  const old = new Set(parts.map((o) => o.geometryId!));
  if(Object.keys(groups).length)host.vertexGroups=groups;
  host.geometryId = uid("geo");
  host.primitive = null;
  host.materialId = base;
  host.faceMaterials = Object.keys(slots).length ? slots : undefined;
  doc.geometries[host.geometryId] = { mesh, rev: 1 };
  doc.objects = doc.objects.filter((o) => !drop.has(o.id));
  for (const o of doc.objects) if (o.geometryId) old.delete(o.geometryId);
  for (const id of old) delete doc.geometries[id];
  return host.id;
}
