import { uid, MODIFIER_LABEL, type Doc, type Modifier, type SceneObject } from "./types";
import { evaluateMesh } from "./evaluate";
import { validateMesh } from "./mesh";
import { checkSlots } from "./finishes";
import { auditSurface } from "./audit";
const fields: Record<string, string[]> = {
  subsurf: ["levels"],
  mirror: ["axis"],
  bevel: ["amount", "segments", "profile"],
  array: ["count", "offset"],
  solidify: ["thickness"],
  smooth: ["strength", "iterations"],
  shrinkwrap: ["targetId", "strength", "amount"],
  decimate: ["ratio"],
  displace: ["strength", "scale"],
  triangulate: [],
  deform: ["angle", "axis", "deform"],
  boolean: ["targetId", "operation"],
};
function patch(m: Modifier, options: unknown) {
  if (!options || typeof options !== "object" || Array.isArray(options) || !Object.hasOwn(fields, m.type))
    throw Error("Unsupported modifier or options.");
  for (const [k, v] of Object.entries(options)) {
    if (k === "enabled" && typeof v === "boolean") {
      m.enabled = v;
      continue;
    }
    if (!fields[m.type].includes(k)) throw Error("Invalid " + m.type + " setting: " + k);
    const enums: Record<string, string[]> = {
      axis: ["x", "y", "z"],
      operation: ["union", "intersection", "difference"],
      deform: ["bend", "twist", "taper"],
    };
    const limit: Record<string, number> = { levels: 3, count: 30, iterations: 10, segments: 8 };
    if (
      Object.hasOwn(enums, k)
        ? !enums[k].includes(v)
        : k === "offset"
          ? !Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite)
          : k === "targetId"
            ? typeof v !== "string"
            : !Number.isFinite(v) ||
              (limit[k] && (!Number.isInteger(v) || v < 1 || v > limit[k])) ||
              (["profile", "ratio"].includes(k) && (v < 0 || v > 1)) ||
              (m.type === "bevel" && k === "amount" && v <= 0)
    )
      throw Error("Invalid " + k + " for " + m.type);
    Object.assign(m, { [k]: v });
  }
}
export function stack(d: Doc, o: SceneObject, action: string, index: number | string, options?: unknown) {
  const geo = o.geometryId && d.geometries[o.geometryId];
  if (!geo) throw Error("Choose a mesh.");
  const list = o.modifiers;
  if (action === "add") {
    if (typeof index !== "string" || !Object.hasOwn(fields, index)) throw Error("Unknown modifier.");
    const type = index as Modifier["type"];
    const m = { type, id: uid("mod"), name: MODIFIER_LABEL[type], enabled: true };
    patch(m, options ?? {});
    list.push(m);
  } else {
    if (typeof index !== "number" || !Number.isInteger(index) || !list[index] || list[index].recipe)
      throw Error("Use a zero-based stack index on a standard modifier.");
    if (action === "set") patch(list[index], options);
    else if (action === "move") {
      if (typeof options !== "number" || !Number.isInteger(options) || !list[options] || list[options].recipe)
        throw Error("Invalid destination.");
      list.splice(options, 0, ...list.splice(index, 1));
    } else if (action === "remove") list.splice(index, 1);
    else if (action !== "apply") throw Error("Choose add, set, move, remove or apply.");
  }
  checkSlots(o);
  let estimate = geo.mesh.pos.length / 3;
  for (const m of list) {
    if (!m.enabled) continue;
    if (["boolean", "shrinkwrap"].includes(m.type)) {
      const target = d.objects.find((x) => x.id === m.targetId);
      if (!target?.geometryId || target === o) throw Error("Choose a different mesh target.");
      if (
        m.type === "boolean" &&
        (auditSurface(geo.mesh).open || auditSurface(d.geometries[target.geometryId].mesh).open)
      )
        throw Error("Boolean requires closed meshes.");
    }
    estimate *=
      m.type === "array"
        ? (m.count ?? 3)
        : m.type === "subsurf"
          ? 4 ** (m.levels ?? 1)
          : m.type === "mirror" || m.type === "solidify"
            ? 2
            : m.type === "bevel"
              ? 4 * (m.segments ?? 1)
              : 1;
    if (estimate > 400000) throw Error("Reduce modifier complexity.");
  }
  const apply = action === "apply" && typeof index === "number";
  if (
    apply &&
    (!list[index].enabled ||
      geo.detail ||
      geo.layers?.length ||
      o.skin ||
      o.jointBinding ||
      o.shapes?.length ||
      o.cache)
  )
    throw Error("Apply enabled modifiers on an unbound base mesh.");
  const result = evaluateMesh({ ...o, modifiers: apply ? list.slice(0, index + 1) : list }, d, { applySkin: false });
  const error = validateMesh(result);
  if (error || !result.faces.length) throw Error(error || "The stack produced no faces.");
  if (apply) {
    if ((geo.mesh.uvs && !result.uvs) || (geo.mesh.seams?.length && !result.seams) || (geo.mesh.mask && !result.mask))
      throw Error("Applying this stack would discard UVs, seams or masks.");
    if (d.objects.some((x) => x !== o && x.geometryId === o.geometryId)) o.geometryId = uid("geo");
    d.geometries[o.geometryId!] = { mesh: result, rev: geo.rev + 1 };
    o.primitive = null;
    list.splice(0, index + 1);
  }
  return result.pos.length / 3;
}
