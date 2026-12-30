import type { LumenState } from "./store";
import { Vector3 } from "three";
import { edgeKey, validateMesh, type PolyMesh } from "./mesh";

export type Edge = [number, number];
type Corner = { prev: number; next: number; face: number };
export type BevelSettings = { width: number; segments: number; profile: number };
export const initialBevel: BevelSettings = { width: 0.1, segments: 3, profile: 0.5 };

// A single cut ends in the third face. Two meeting cuts share a miter
// across the corner, so both strips reuse exactly the same boundary.
export function bevelEdges(mesh: PolyMesh, edges: Edge[], { width, segments, profile }: BevelSettings) {
  if (!Array.isArray(edges) || !edges.length) throw Error("Select at least one edge.");
  if (
    !Number.isFinite(width) ||
    width <= 0 ||
    !Number.isInteger(segments) ||
    segments < 1 ||
    segments > 16 ||
    !Number.isFinite(profile) ||
    profile < 0 ||
    profile > 1
  )
    throw Error("Use positive width, 1–16 segments and a profile from 0 to 1.");
  const selected = new Set<string>(),
    corners = new Map<number, Corner[]>();
  for (const pair of edges) {
    if (
      !Array.isArray(pair) ||
      pair.length !== 2 ||
      pair[0] === pair[1] ||
      !pair.every((v) => Number.isInteger(v) && v >= 0 && v * 3 < mesh.pos.length)
    )
      throw Error("Invalid edge indices.");
    selected.add(edgeKey(...pair));
    for (const v of pair) corners.set(v, []);
  }
  if (mesh.pos.length / 3 + corners.size * segments > 400000)
    throw Error("Reduce bevel segments to stay below 400,000 vertices.");
  const cut = (a: number, b: number) => selected.has(edgeKey(a, b));
  mesh.faces.forEach((face, fi) =>
    face.forEach((v, i) =>
      corners
        .get(v)
        ?.push({ face: fi, prev: face[(i + face.length - 1) % face.length], next: face[(i + 1) % face.length] }),
    ),
  );
  const out: PolyMesh = {
    pos: mesh.pos.slice(),
    faces: [],
    normalWeight: mesh.normalWeight,
    mask: mesh.mask?.slice(),
    uvs: mesh.uvs ? [] : undefined,
  };
  const point = (v: number) => new Vector3().fromArray(mesh.pos, v * 3);
  const replacements = new Map<string, number[]>(),
    ends = new Map<string, number[]>();
  const caps: number[][] = [];
  const weights = new Map<number, Map<number, number>>();
  const endpoint = (v: number, w: number) => ends.get(v + ":" + w)!;
  for (const [v, ring] of corners) {
    const neighbors = new Set(ring.map((c) => c.next));
    if (
      ring.length !== 3 ||
      neighbors.size !== 3 ||
      new Set(ring.map((c) => c.prev)).size !== 3 ||
      ring.some((c) => !neighbors.has(c.prev) || c.prev === c.next)
    )
      throw Error("Select edges with three consistently wound faces at each end.");
    const directions = [...neighbors].map((n) => point(n).sub(point(v)).normalize());
    if (Math.abs(directions[0].cross(directions[1]).dot(directions[2])) < 1e-6)
      throw Error("Bevel requires a solid corner.");
    const chosen = [...neighbors].filter((w) => cut(v, w));
    if (!chosen.length) throw Error("Selection contains a missing edge.");

    const base = point(v),
      lengths = new Map<number, number>();
    for (const n of neighbors) {
      const len = base.distanceTo(point(n));
      if (width >= len / 2) throw Error("Reduce width below half the shortest adjacent edge.");
      lengths.set(n, len);
    }
    if (chosen.length === 3) {
      // Each incident face contributes one inset vertex. The three strips
      // share these vertices and meet along a rounded triangle fan.
      const add = (factors: Map<number, number>, id = out.pos.length / 3) => {
        const p = base.clone();
        let mask = mesh.mask?.[v] ?? 0;
        for (const [n, t] of factors) {
          p.addScaledVector(point(n).sub(base), t);
          if (mesh.mask) mask += (mesh.mask[n] - mesh.mask[v]) * t;
        }
        p.toArray(out.pos, 3 * id);
        if (out.mask) out.mask[id] = mask;
        weights.set(id, factors);
        return id;
      };
      const fraction = (n: number, t: number) => (width * t) / lengths.get(n)!;
      for (const [i, c] of ring.entries()) {
        const id = add(
          new Map([
            [c.prev, fraction(c.prev, 1)],
            [c.next, fraction(c.next, 1)],
          ]),
          i === 0 ? v : undefined,
        );
        replacements.set(c.face + ":" + v, [id]);
      }
      const center = add(
        new Map(chosen.map((n) => [n, fraction(n, ((1 - profile) * 2) / 3 + profile * (1 - 1 / Math.sqrt(3)))])),
      );
      for (const c of ring) {
        const other = ring.find((x) => x.prev === c.next)!;
        const arc = [replacements.get(c.face + ":" + v)![0]];
        for (let k = 1; k < segments; k++) {
          const t = k / segments,
            den = (1 - t) ** 2 + t * t + Math.SQRT2 * (1 - t) * t;
          const blend = (u: number) => (1 - profile) * u + (profile * u * u) / den;
          arc.push(
            add(
              new Map([
                [c.next, fraction(c.next, 1)],
                [c.prev, fraction(c.prev, blend(1 - t))],
                [other.next, fraction(other.next, blend(t))],
              ]),
            ),
          );
        }
        arc.push(replacements.get(other.face + ":" + v)![0]);
        ends.set(v + ":" + c.next, arc);
        for (let k = 0; k < segments; k++) caps.push([center, arc[k + 1], arc[k]]);
      }
      continue;
    }
    const first = ring.find((c) => c.next === chosen[0])!;
    // Start on the face containing the directed edge v -> chosen[0].
    const single = chosen.length === 1;
    const from = single ? [first.prev] : cut(v, first.prev) ? chosen : [first.prev];
    const to = single
      ? [ring.find((c) => c.prev === chosen[0])!.next]
      : from.length === 2
        ? [...neighbors].filter((n) => !cut(v, n))
        : chosen;
    const arc: number[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments,
        w = (1 - t) * t * Math.SQRT2;
      const denominator = (1 - t) ** 2 + t * t + w;
      // Rational quadratic, interpolated from a straight chamfer to a round corner.
      const blend = (u: number) => (1 - profile) * u + (profile * u * u) / denominator;
      const factors = new Map<number, number>();
      for (const n of from) factors.set(n, (blend(1 - t) * width) / lengths.get(n)!);
      for (const n of to) factors.set(n, (blend(t) * width) / lengths.get(n)!);
      const p = base.clone();
      let mask = mesh.mask?.[v] ?? 0;
      for (const [n, f] of factors) {
        p.addScaledVector(point(n).sub(base), f);
        if (mesh.mask) mask += (mesh.mask[n] - mesh.mask[v]) * f;
      }
      const id = i === 0 ? v : out.pos.length / 3;
      p.toArray(out.pos, id * 3);
      if (out.mask) out.mask[id] = mask;
      weights.set(id, factors);
      arc.push(id);
    }
    const reverse = arc.slice().reverse();
    for (const c of ring) {
      const prev = cut(v, c.prev),
        next = cut(v, c.next);
      const start = from.length === 2 ? prev && next : from[0] === c.prev || from[0] === c.next;
      const ids = !prev && !next ? (c.prev === from[0] ? arc : reverse) : [start ? arc[0] : arc[segments]];
      replacements.set(c.face + ":" + v, ids);
      if (next) ends.set(v + ":" + c.next, start ? arc : reverse);
    }
  }
  function addFace(ids: number[], uv?: number[][]) {
    out.faces.push(ids);
    if (out.uvs) out.uvs.push(uv!);
  }
  const seamKeys = new Set(mesh.seams);
  const seams = new Set<string>();
  mesh.faces.forEach((face, fi) => {
    const ids: number[] = [],
      uv: number[][] = [];
    const row = mesh.uvs?.[fi];
    const parts = face.map((v) => replacements.get(fi + ":" + v) ?? [v]);
    face.forEach((v, i) => {
      const next = (i + 1) % face.length;
      if (seamKeys.has(edgeKey(v, face[next]))) seams.add(edgeKey(parts[i].at(-1)!, parts[next][0]));
      for (const id of parts[i]) {
        ids.push(id);
        if (row) {
          const pair = row[i].slice();
          for (const [n, f] of weights.get(id) ?? []) {
            if (!f) continue;
            const j = face.indexOf(n);
            for (let k = 0; k < 2; k++) pair[k] += (row[j][k] - row[i][k]) * f;
          }
          uv.push(pair);
        }
      }
    });
    // Anchor fan triangulation away from a straight multi-segment cut.
    const anchor = parts.findIndex((p) => p.length === 1);
    if (anchor > 0 && parts[0].length > 1) {
      const offset = parts.slice(0, anchor).reduce((sum, p) => sum + p.length, 0);
      addFace(ids.slice(offset).concat(ids.slice(0, offset)), uv.slice(offset).concat(uv.slice(0, offset)));
    } else addFace(ids, uv);
  });
  for (const key of selected) {
    const [a, b] = key.split(":").map(Number);
    const left = endpoint(a, b),
      right = endpoint(b, a)?.slice().reverse();
    if (!left || !right) throw Error("Selection contains a missing edge.");
    for (let i = 0; i < segments; i++) {
      const t = i / segments,
        u = (i + 1) / segments;
      addFace(
        [right[i], left[i], left[i + 1], right[i + 1]],
        [
          [1, t],
          [0, t],
          [0, u],
          [1, u],
        ],
      );
    }
  }
  for (const cap of caps)
    addFace(cap, [
      [0.5, 1],
      [0, 0],
      [1, 0],
    ]);
  if (mesh.seams) out.seams = [...seams];
  const error = validateMesh(out);
  if (error) throw Error(error);
  return out;
}

type Preview = { mesh?: PolyMesh; error?: string };
let cached: { mesh: PolyMesh; edges: Edge[]; settings: BevelSettings; result: Preview } | undefined;
// The panel and viewport consume the same immutable result. Orbit and
// unrelated store updates must not repeat the topology operation.
export function previewBevel(s: LumenState): Preview | undefined {
  if (s.tool !== "bevel" || s.mode !== "edit" || s.elem !== "edge" || !s.selEdges.length) {
    cached = undefined;
    return;
  }
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  if (!obj?.geometryId) return;
  if (obj.faceMaterials) return { error: "Clear face finishes before beveling." };
  const asset = s.doc.geometries[obj.geometryId];
  if (
    obj.locked ||
    obj.cache ||
    obj.skin ||
    obj.jointBinding ||
    obj.shapes?.length ||
    asset.detail ||
    asset.layers?.length ||
    obj.modifiers.some((m) => m.recipe)
  )
    return {
      error: "Use an unlocked, unbound mesh without shape keys, sculpt layers, generators or simulation caches.",
    };
  const mesh = asset.mesh,
    edges = s.selEdges,
    settings = s.bevelSettings ?? initialBevel;
  if (cached?.mesh === mesh && cached.edges === edges && cached.settings === settings) return cached.result;
  let result: Preview;
  try {
    result = { mesh: bevelEdges(mesh, edges, settings) };
  } catch (e) {
    result = { error: (e as Error).message };
  }
  cached = { mesh, edges, settings, result };
  return result;
}
