import { boxUnwrap } from "./mesh";
import { makeMaterial } from "./materials";
import { uid, type Doc, type SceneObject } from "./types";

export function removeObject(doc: Doc, target: SceneObject) {
  const id = target.id;
  const dependent = doc.objects.find(
    (o) =>
      o.id !== id &&
      (o.parentId === id ||
        o.armatureId === id ||
        o.body?.tether === id ||
        o.modifiers.some((m) => m.targetId === id) ||
        o.jointBinding?.joints.includes(id)),
  );
  if (dependent) throw Error(dependent.name + " depends on this object. Detach it first.");
  if (doc.settings.studio?.camera === id) throw Error("Choose another Studio camera first.");
  doc.objects = doc.objects.filter((o) => o.id !== id);
  if (target.geometryId && !doc.objects.some((o) => o.geometryId === target.geometryId))
    delete doc.geometries[target.geometryId];
}

export function assignUV(doc: Doc, o: SceneObject, value: unknown) {
  const old = o.geometryId;
  const geo = old && doc.geometries[old];
  if (!geo) throw Error("Choose a mesh for UV assignment.");
  if (o.cache) throw Error("Clear the simulation cache before replacing UVs.");
  if (geo.detail) throw Error("Apply multiresolution detail before replacing UVs.");
  const mesh = geo.mesh;
  const loops = value === "box" ? boxUnwrap(mesh).uvs : value;
  if (
    !Array.isArray(loops) ||
    loops.length !== mesh.faces.length ||
    !mesh.faces.every(
      (face, i) =>
        Array.isArray(loops[i]) &&
        loops[i].length === face.length &&
        face.every((_, j) => {
          const uv = loops[i][j];
          return Array.isArray(uv) && uv.length === 2 && uv.every(Number.isFinite);
        }),
    )
  )
    throw Error("Provide one [u,v] pair per face corner or use 'box'.");
  if (doc.objects.some((other) => other !== o && other.geometryId === old)) o.geometryId = uid("geo");
  doc.geometries[o.geometryId!] = { ...geo, rev: geo.rev + 1, mesh: { ...mesh, uvs: structuredClone(loops) } };
}

const channels = {
  color: "mapUrl",
  normal: "normalUrl",
  roughness: "roughnessUrl",
  metalness: "metalnessUrl",
  emission: "emissionUrl",
} as const;
export function assignTexture(doc: Doc, o: SceneObject, image: unknown, channel: unknown = "color") {
  if (!o.geometryId) throw Error("Choose a mesh.");
  if (typeof channel !== "string" || !Object.hasOwn(channels, channel)) throw Error("Unknown texture channel.");
  if (
    image !== null &&
    (typeof image !== "string" || !/^data:image\/(png|jpeg|webp);base64,[a-zA-Z0-9+/]+={0,2}$/.test(image))
  )
    throw Error("Use an embedded PNG, JPEG or WebP data URL, or null to clear.");
  const original = doc.materials.find((m) => m.id === o.materialId);
  const mat = original ? structuredClone(original) : makeMaterial(o.name);
  mat.id = uid("mat");
  mat[channels[channel as keyof typeof channels]] = image;
  if (channel === "color" && image) {
    mat.useNodes = false;
    mat.color = "#ffffff";
  }
  doc.materials.push(mat);
  o.materialId = mat.id;
}
