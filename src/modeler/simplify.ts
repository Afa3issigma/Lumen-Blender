import { MeshoptSimplifier as opt } from "meshoptimizer";
import { edgeKey, faceNormal, triangulateMesh, validateMesh, type PolyMesh } from "./mesh";
import { Vector3 } from "three";

export const ready = opt.ready;
export type Level = PolyMesh & { slots?: Record<number, string>; target?: number; before?: number };
export async function simplify(mesh: PolyMesh, ratios: number[]) {
  await ready;
  return reduceLevels(mesh, ratios).levels;
}
export function reduceLevels(mesh: PolyMesh, ratios: number[], materials: Record<number, string> = {}) {
  if (
    !Array.isArray(ratios) ||
    !ratios.length ||
    ratios.length > 8 ||
    ratios.some((r, i) => !Number.isFinite(r) || r <= 0 || r > 1 || (i && r >= ratios[i - 1]))
  )
    throw Error("Use 1–8 descending ratios above zero and at most 1.");
  const error = validateMesh(mesh);
  if (error) throw Error(error);
  const tri = triangulateMesh(mesh);
  const slots = mesh.faces.flatMap((f, i) => Array<string>(f.length - 2).fill(materials[i] ?? ""));
  const warnings: string[] = [];
  const points = Array.from({ length: mesh.pos.length / 3 }, (_, i) => new Vector3().fromArray(mesh.pos, i * 3));
  const coords = points.map((p) => p.toArray().join(","));
  const duplicate = points.length - new Set(coords).size;
  const roots = points.map((_, i) => i);
  const root = (i: number) => {
    while (i !== roots[i]) {
      roots[i] = roots[roots[i]];
      i = roots[i];
    }
    return i;
  };
  const weld = (a: number, b: number) => {
    roots[root(b)] = root(a);
  };
  const pinned = new Set<number>();
  for (const e of mesh.seams ?? []) for (const i of e.split(":")) pinned.add(+i);
  const normals = tri.faces.map((f) => new Vector3(...faceNormal(tri, f)));
  const valid = tri.faces.map(
    ([a, b, c]) => points[b].clone().sub(points[a]).cross(points[c].clone().sub(points[a])).lengthSq() > 1e-24,
  );
  const edges = new Map<string, number[]>();
  tri.faces.forEach((f, i) => {
    if (!valid[i]) return;
    f.forEach((a, j) => {
      const b = f[(j + 1) % 3],
        key = coords[a] < coords[b] ? coords[a] + "/" + coords[b] : coords[b] + "/" + coords[a];
      if (!edges.has(key)) edges.set(key, []);
      edges.get(key)!.push(3 * i + j);
    });
  });
  const corner = (k: number) => tri.faces[Math.floor(k / 3)][k % 3];
  const uvAt = (k: number) => tri.uvs?.[Math.floor(k / 3)]?.[k % 3] ?? [0, 0];
  const next = (k: number) => (k % 3 === 2 ? k - 2 : k + 1);
  // Weld only coincident, oppositely directed manifold edges with compatible attributes.
  const creases=new Set<number>();
  for (const group of edges.values()) {
    const [a, b] = group,
      i = Math.floor(a / 3),
      j = Math.floor(b / 3);
    const same = (u: number, v: number) =>
      coords[corner(u)] === coords[corner(v)] && uvAt(u).join() === uvAt(v).join();
    if (
      group.length !== 2 ||
      !same(a, next(b)) ||
      !same(next(a), b) ||
      slots[i] !== slots[j] ||
      normals[i].dot(normals[j]) < 0.707107 ||
      group.some((k) => pinned.has(corner(k)) || pinned.has(corner(next(k))))
    ) {
      // Don't propagate a crease to neighbouring edges.
      continue;
    }
    weld(corner(a), corner(next(b)));
    weld(corner(next(a)), corner(b));
  }
  for (const group of edges.values()) {
    const [a, b] = group,
      i = Math.floor(a / 3),
      j = Math.floor(b / 3);
    if (
      group.length !== 2 ||
      slots[i] !== slots[j] ||
      normals[i].dot(normals[j]) < 0.707107 ||
      root(corner(a)) !== root(corner(next(b))) ||
      root(corner(next(a))) !== root(corner(b)) ||
      uvAt(a).join() !== uvAt(next(b)).join() ||
      uvAt(next(a)).join() !== uvAt(b).join()
    )
      for (const k of group) {
        if(group.length===2 && normals[i].dot(normals[j])<.707107){
          creases.add(root(corner(k)));creases.add(root(corner(next(k))));
        }
        pinned.add(corner(k));
        pinned.add(corner(next(k)));
      }
  }
  const locks = new Set([...pinned].map(root));
  // Preserve adjacent samples as well as the crease. Otherwise smooth
  // cap normals can interpolate all the way across a simplified side.
  for(const face of tri.faces)if(face.some(v=>creases.has(root(v))))for(const v of face)locks.add(root(v));
  // Retain the centre of a capped fan. Collapsing it onto a straight
  // boundary can leave zero-area triangles between locked samples.
  const movable = new Set<number>();
  for (const face of tri.faces) {
    const free = face.map(root).filter((v) => !locks.has(v));
    if (free.length > 1) for (const v of free) movable.add(v);
  }
  for (const v of roots) if (!movable.has(root(v))) locks.add(root(v));
  const welded = points.length - new Set(roots.map(root)).size;
  const removed = valid.filter((v) => !v).length;
  if (duplicate || removed)
    warnings.push(
      duplicate +
        " duplicate positions, " +
        welded +
        " compatible vertices welded, " +
        removed +
        " degenerate triangles excluded from copies.",
    );
  const original: number[] = [],
    pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    tags: string[] = [],
    ids = new Map<string, number>();
  tri.faces.forEach((f, i) => {
    if (!valid[i]) return;
    f.forEach((v, j) => {
      const pair = uvAt(i * 3 + j),
        id = root(v),
        key = [id, ...pair, slots[i]].join("/");
      if (!ids.has(key)) {
        ids.set(key, ids.size);
        original.push(id);
        tags.push(slots[i]);
        pos.push(...points[id].toArray());
        uv.push(...pair);
      }
      indices.push(ids.get(key)!);
    });
  });
  if (!indices.length) throw Error("No non-degenerate triangles.");
  const vertices = new Float32Array(pos),
    attributes = new Float32Array(uv),
    input = new Uint32Array(indices);
  const lock = new Uint8Array(original.map((i) => +locks.has(i)));
  let previous = tri.faces.length;
  const levels: Level[] = [];
  const reason =
    "Borders, UV seams, sharp edges, material boundaries or the error limit prevent further reduction.";
  for (const ratio of ratios) {
    if (ratio === 1) continue;
    const target = Math.max(1, Math.floor(tri.faces.length * ratio));
    const [out] = opt.simplifyWithAttributes(
      input,
      vertices,
      3,
      attributes,
      2,
      [0.2, 0.2],
      lock,
      target * 3,
      0.08,
      ["LockBorder","Regularize"],
    );
    if (!out.length || out.length / 3 >= previous) {
      warnings.push("Skipped " + ratio + ": " + reason);
      continue;
    }
    const result: Level = {
      pos: [],
      faces: [],
      uvs: mesh.uvs ? [] : undefined,
      normalWeight: mesh.normalWeight,
      target: ratio,
      before: tri.faces.length,
    };
    const used = new Map<number, number>();
    let unsafe = false;
    for (let i = 0; i < out.length; i += 3) {
      const face = Array.from(out.slice(i, i + 3));
      const slot = tags[face[0]];
      if (face.some((v) => tags[v] !== slot)) unsafe = true;
      if (slot) (result.slots ??= {})[i / 3] = slot;
      const [a, b, c] = face.map((v) => points[original[v]]);
      if (b.clone().sub(a).cross(c.clone().sub(a)).lengthSq() <= 1e-24) unsafe = true;
      result.faces.push(
        face.map((k) => {
          const id = original[k];
          if (!used.has(id)) {
            used.set(id, used.size);
            result.pos.push(...points[id].toArray());
          }
          return used.get(id)!;
        }),
      );
      result.uvs?.push(face.map((k) => uv.slice(2 * k, 2 * k + 2)));
    }
    if (unsafe || new Set(Object.values(result.slots ?? {})).size !== new Set(Object.values(materials)).size) {
      warnings.push("Skipped " + ratio + " to protect geometry or face finishes.");
      continue;
    }
    if (mesh.seams)
      result.seams = mesh.seams.flatMap((e) => {
        const [a, b] = e.split(":").map((i) => used.get(root(+i)));
        return a === undefined || b === undefined ? [] : [edgeKey(a, b)];
      });
    const error = validateMesh(result);
    if (error) throw Error(error);
    previous = result.faces.length;
    if (previous > target + 1) warnings.push("Target " + target + ", kept " + previous + ". " + reason);
    levels.push(result);
  }
  return { levels, warnings };
}
