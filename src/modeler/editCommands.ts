import { Matrix4, Vector3, Euler, Quaternion } from "three";
import { type Doc, type SceneObject as Obj, type Vec3, uid, type Keyframe } from "./types";
import { tracks } from "./rigCommands";
import { auditSurface } from "./audit";
import { scanSurfaces } from "./intersections";
import { inspectExport } from "./exportAudit";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import { frameDoc } from "./studioCore";
import { sampleObject } from "./anim";
import { mergeMeshes } from "./merge";
import { slide } from "./creation";
import { unwrap } from "./uv";
import { voxelRemesh } from "./remesh";
import { retopologize } from "./retopo";
import {
  flipFaces,
  weld,
  transformMesh,
  validateMesh,
  proportionalWeights,
  moveVerts,
  edgeList,
  vertexNormals,
  laplacianSmooth,
  type PolyMesh,
} from "./mesh";

const local = (o: Obj) => new Matrix4().fromArray(objectMatrixElements(o));
function inverse(m: Matrix4) {
  if (Math.abs(m.determinant()) < 1e-10) throw Error("Zero scale.");
  return m.clone().invert();
}
function replace(doc: Doc, o: Obj, mesh: PolyMesh) {
  const error = validateMesh(mesh);
  if (error || !mesh.faces.length) throw Error(error ?? "Operation removed every face.");
  const old = o.geometryId!;
  o.geometryId = uid("geo");
  o.primitive = null;
  doc.geometries[o.geometryId] = { mesh, rev: 1 };
  if (!doc.objects.some((x) => x.geometryId === old)) delete doc.geometries[old];
}
export function applyTransform(doc: Doc, o: Obj, origin?: Vec3) {
  const asset = doc.geometries[o.geometryId!];
  if (
    !asset ||
    o.locked ||
    asset.detail ||
    asset.layers?.length ||
    o.modifiers.length ||
    o.skin ||
    o.body ||
    o.shapes?.length ||
    o.cache ||
    o.jointBinding ||
    doc.objects.some((x) => x.parentId === o.id)
  )
    throw Error(o.name + ": apply to an unlocked unbound mesh without children, modifiers or simulation.");
  const delta = origin
    ? new Matrix4().makeTranslation(
        ...new Vector3(...origin)
          .applyMatrix4(inverse(new Matrix4().fromArray(objectMatrixElements(o, doc))))
          .toArray(),
      )
    : local(o);
  const back = inverse(delta);
  function split(m: Matrix4) {
    const p = new Vector3(),
      q = new Quaternion(),
      s = new Vector3();
    m.decompose(p, q, s);
    if (new Matrix4().compose(p, q, s).elements.some((x, i) => Math.abs(m.elements[i] - x) > 1e-6))
      throw Error(o.name + ": motion would shear. Keep transforms.");
    const e = new Euler().setFromQuaternion(q);
    return { position: p.toArray() as Vec3, rotation: [e.x, e.y, e.z] as Vec3, scale: s.toArray() as Vec3 };
  }
  for (const t of tracks(o)) {
    if (!t.keys.length) continue;
    const frames = t.keys.map((k) => k.frame),
      start = Math.min(...frames),
      end = Math.max(...frames),
      keys: Keyframe[] = [];
    if (!frames.every(Number.isInteger) || end - start > 2400) throw Error("Use integer keys within 2401 frames.");
    for (let f = start; f <= end; f++) {
      const p = sampleObject({ ...o, keyframes: t.keys }, f, doc.settings.interp);
      keys.push({
        frame: f,
        ease: "linear",
        ...split(
          local({
            ...o,
            position: p.position ?? o.position,
            rotation: p.rotation ?? o.rotation,
            scale: p.scale ?? o.scale,
          }).multiply(back),
        ),
      });
    }
    t.keys.splice(0, t.keys.length, ...keys);
  }
  Object.assign(o, split(local(o).multiply(back)));
  const m = { ...asset.mesh, pos: transformMesh(asset.mesh, delta.elements).pos };
  replace(doc, o, delta.determinant() < 0 ? flipFaces(m, null) : m);
}
export function mergeCopy(doc: Doc, parts: Obj[], opts: { mode: string; frame?: number }) {
  const keep = opts.mode === "rigged",
    arm = parts[0].armatureId;
  if (!keep && (opts.mode !== "static" || !Number.isInteger(opts.frame)))
    throw Error("Choose static with frame or rigged.");
  const view = keep ? doc : frameDoc(doc, opts.frame!);
  const copies: Obj[] = [],
    skin: NonNullable<Obj["skin"]> = [];
  const groups: Record<string, number[]> = Object.create(null);
  let offset = 0;
  for (const src of parts) {
    const o = view.objects.find((t) => t.id === src.id)!;
    if (
      o.locked ||
      !o.visible ||
      o.modifiers.length ||
      (keep && (!arm || arm !== o.armatureId || !o.skin || !o.bindMatrix || tracks(o).some((t) => t.keys.length)))
    )
      throw Error(
        o.name +
          " · " +
          tracks(o)
            .map((t) => t.name)
            .join(", ") +
          " · show and unlock meshes, apply modifiers and choose one common rig or a static frame.",
      );
    const base = keep ? doc.geometries[o.geometryId!].mesh : evaluateMesh(o, view, { frame: opts.frame });
    const m = keep ? o.bindMatrix! : objectMatrixElements(o, view);
    const mesh = { ...base, pos: transformMesh(base, m).pos };
    for (const [key, ids] of Object.entries(o.vertexGroups ?? {}))
      (groups[key] ??= []).push(...ids.map((i) => i + offset));
    offset += mesh.pos.length / 3;
    if (keep) for (const row of o.skin!) skin.push(structuredClone(row));
    const geometryId = uid("geo");
    doc.geometries[geometryId] = {
      mesh: new Matrix4().fromArray(m).determinant() < 0 ? flipFaces(mesh, null) : mesh,
      rev: 1,
    };
    const copy: Obj = {
      id: uid("obj"),
      kind: "mesh",
      geometryId,
      name: o.name + " merged",
      position: [0, 0, 0],
      rotation: [0, 0, 0],
      scale: [1, 1, 1],
      parentId: null,
      visible: true,
      locked: false,
      smooth: o.smooth,
      materialId: o.materialId,
      faceMaterials: o.faceMaterials,
      modifiers: [],
      keyframes: [],
    };
    copies.push(copy);
    doc.objects.push(copy);
  }
  const host = copies[0];
  mergeMeshes(
    doc,
    copies.map((x) => x.id),
    host.id,
  );
  host.vertexGroups = groups;
  if (keep) {
    host.skin = skin;
    host.armatureId = arm;
    host.bindMatrix = new Matrix4().elements;
  }
  return host.id;
}
export function loop(mesh: PolyMesh, [a, b]: [number, number]) {
  const adjacent = new Map<number, Set<number>>();
  for (const [i, j] of edgeList(mesh))
    for (const [x, y] of [
      [i, j],
      [j, i],
    ]) {
      if (!adjacent.has(x)) adjacent.set(x, new Set());
      adjacent.get(x)!.add(y);
    }
  if (!adjacent.get(a)?.has(b)) throw Error("Choose an existing edge.");
  const used = new Set([a, b]),
    edges: [number, number][] = [[a, b]];
  for (let [prev, at] of [
    [a, b],
    [b, a],
  ]) {
    while (adjacent.get(at)?.size === 4) {
      const next = new Set(adjacent.get(at));
      for (const f of mesh.faces) if (f.includes(prev) && f.includes(at)) for (const i of f) next.delete(i);
      if (next.size !== 1) break;
      const n = [...next][0];
      edges.push([at, n]);
      if (used.has(n)) break;
      used.add(n);
      prev = at;
      at = n;
    }
  }
  return edges;
}
export function geometry(doc: Doc, o: Obj, op: string, p: any) {
  const asset = doc.geometries[o.geometryId!];
  if (!asset || asset.detail || asset.layers?.length || o.cache)
    throw Error("Use a mesh without live detail layers or caches.");
  const m = asset.mesh;
  if (
    ["weld", "retopo", "remesh"].includes(op) &&
    (o.skin ||
      o.jointBinding ||
      o.vertexGroups ||
      o.shapes?.length ||
      o.faceMaterials ||
      m.uvs ||
      m.mask ||
      m.seams?.length)
  )
    throw Error(
      "Topology changes need a plain mesh without UVs, masks, seams, groups, face finishes, shapes or weights.",
    );
  const ids: number[] = p.vertices ?? [];
  if (!Array.isArray(ids) || ids.some((i) => !Number.isInteger(i) || i < 0 || i >= m.pos.length / 3))
    throw Error("Invalid vertices.");
  let mesh: PolyMesh;
  switch (op) {
    case "group":
      if (typeof p.name !== "string" || !p.name.trim()) throw Error("Name the group.");
      o.vertexGroups = { ...o.vertexGroups, [p.name]: [...new Set(ids)] };
      return;
    case "unwrap":
      mesh = unwrap(m);
      break;
    case "weld":
      if (!(p.distance > 0)) throw Error("Use positive distance.");
      mesh = weld(m, p.distance);
      break;
    case "remesh":
      mesh = voxelRemesh(m, p.resolution ?? 24);
      break;
    case "retopo":
      mesh = retopologize(m, p.target ?? 1500);
      break;
    case "normals":
      mesh = flipFaces(m, auditSurface(m).inward);
      break;
    case "slide":
      mesh = slide(m, p.edges ?? loop(m, p.edge), p.ratio);
      break;
    case "shade":
      if (
        p.creaseAngle !== undefined &&
        (!Number.isFinite(p.creaseAngle) || p.creaseAngle < 0 || p.creaseAngle > Math.PI)
      )
        throw Error("Crease angle is 0 to pi radians.");
      o.smooth = !!p.smooth;
      mesh = { ...m, creaseAngle: p.creaseAngle };
      break;
    case "brush":
    case "move": {
      if (!ids.length || !Number.isFinite(p.radius) || p.radius < 0) throw Error("Choose vertices and radius.");
      const weights = proportionalWeights(m, ids, p.radius, p.falloff);
      if (op === "move" || p.kind === "grab") {
        mesh = moveVerts(m, ids, p.delta, weights);
        break;
      }
      const normals = vertexNormals(m),
        smooth = laplacianSmooth(m, null, 1),
        pos = m.pos.slice();
      if (!["inflate", "smooth", "pinch"].includes(p.kind) || !Number.isFinite(p.strength))
        throw Error("Choose inflate, pinch, smooth or grab and a strength.");
      for (const [i, w] of weights)
        for (let j = 0; j < 3; j++) {
          const k = i * 3 + j;
          pos[k] +=
            p.strength *
            w *
            (p.kind === "inflate"
              ? normals[k]
              : (p.kind === "pinch" ? m.pos[ids[0] * 3 + j] : smooth.pos[k]) - m.pos[k]);
        }
      mesh = { ...m, pos };
      break;
    }
    default:
      throw Error("Unknown geometry operation.");
  }
  replace(doc, o, { ...m, ...mesh });
}
export function diagnostics(doc: Doc, overlap = false) {
  const rows = [];
  for (const o of doc.objects) {
    const bones = new Set(
      (o.bones ?? doc.objects.find((x) => x.id === o.armatureId)?.bones ?? []).map((b) => b.id),
    );
    const missing = tracks(o).flatMap((t) =>
      t.keys.filter((k) => k.boneId && !bones.has(k.boneId)).map((k) => [t.name, k.frame, k.boneId]),
    );
    if (missing.length) rows.push({ object: o.name, missing });
    if (!o.geometryId) continue;
    const m = doc.geometries[o.geometryId].mesh,
      seen = new Set<string>(),
      duplicates = [],
      badWeights = [];
    const parent = Array.from({ length: m.pos.length / 3 }, (_, i) => i);
    const root = (i: number) => {
      while (parent[i] !== i) {
        parent[i] = parent[parent[i]];
        i = parent[i];
      }
      return i;
    };
    let triangles = 0;
    for (const f of m.faces) {
      triangles += f.length - 2;
      for (const i of f) parent[root(i)] = root(f[0]);
    }
    for (let i = 0; i < parent.length; i++) {
      const key = m.pos.slice(i * 3, i * 3 + 3).join(",");
      if (seen.has(key)) duplicates.push(i);
      seen.add(key);
      const w = o.skin?.[i];
      if (
        o.skin &&
        (!w?.length ||
          w.some((x) => !bones.has(x.boneId) || !Number.isFinite(x.weight) || x.weight < 0) ||
          Math.abs(w.reduce((sum, x) => sum + x.weight, 0) - 1) > 1e-5)
      )
        badWeights.push(i);
    }
    rows.push({
      object: o.name,
      id: o.id,
      triangles,
      positionBytes: m.pos.length * 8,
      componentsInfo: new Set(parent.map(root)).size,
      duplicates: duplicates.slice(0, 50),
      duplicateCount: duplicates.length,
      badWeights: badWeights.slice(0, 50),
      badCount: badWeights.length,
      ...auditSurface(m),
    });
  }
  return { rows, overlap: overlap ? scanSurfaces(doc) : undefined, preflight: inspectExport(doc) };
}
