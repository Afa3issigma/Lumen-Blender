import * as T from "three";
import { MeshBVH } from "three-mesh-bvh";
import {
  edgeKey,
  cloneMesh,
  lerp,
  sub,
  len,
  edgeList,
  triangulateMesh,
  validateMesh,
  arrayMesh,
  displace,
  joinMeshes,
  simpleDeform,
  type PolyMesh,
  type Vec3,
} from "./mesh";
import { createCube, createSphere } from "./primitives";

type Edge = [number, number];
const point = (m: PolyMesh, i: number) => m.pos.slice(3 * i, 3 * i + 3) as Vec3;
export function bridge(m: PolyMesh, edges: Edge[], twist = 0) {
  const next = new Map<number, number>(),
    selected = new Set(edges.map(([a, b]) => edgeKey(a, b)));
  const counts = new Map<string, number>();
  for (const f of m.faces)
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length],
        key = edgeKey(a, b);
      if (selected.has(key)) {
        next.set(a, b);
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
    });
  if (next.size !== selected.size || [...counts.values()].some((n) => n !== 1))
    throw Error("Choose only open boundary edges with consistent winding.");
  const loops: number[][] = [];
  while (next.size) {
    const start = next.keys().next().value!,
      loop: number[] = [];
    let i = start;
    do {
      if (!next.has(i)) throw Error("Select two complete, separate boundary loops.");
      loop.push(i);
      const j = next.get(i)!;
      next.delete(i);
      i = j;
    } while (i !== start);
    loops.push(loop);
  }
  const [a, b] = loops,
    n = a?.length;
  if (loops.length !== 2 || n !== b.length || n < 3 || n > 4096)
    throw Error("Select two equal boundary loops of 3–4096 edges.");
  b.reverse();
  let best = Infinity,
    offset = 0;
  for (let k = 0; k < n; k++) {
    let cost = 0;
    for (let i = 0; i < n; i++)
      for (let d = 0; d < 3; d++) cost += (m.pos[a[i] * 3 + d] - m.pos[b[(i + k) % n] * 3 + d]) ** 2;
    if (cost < best) {
      best = cost;
      offset = k;
    }
  }
  const out = cloneMesh(m);
  const other = (i: number) => b[(((i + offset + twist) % n) + n) % n];
  a.forEach((v, i) => {
    const f = [a[(i + 1) % n], v, other(i), other(i + 1)];
    if (f.some((p, j) => len(sub(point(m, p), point(m, f[(j + 1) % 4]))) < 1e-9))
      throw Error("Bridge would create collapsed edges.");
    out.faces.push(f);
    out.uvs?.push([
      [(i + 1) / n, 0],
      [i / n, 0],
      [i / n, 1],
      [(i + 1) / n, 1],
    ]);
  });
  return out;
}

export function slide(m: PolyMesh, edges: Edge[], ratio: number) {
  if (!edges.length || Math.abs(ratio) >= 1) throw Error("Select edges and a slide amount below 100%.");
  const selected = new Set(edges.flat()),
    keys = new Set(edges.map((e) => edgeKey(...e)));
  const rails = new Map<number, Set<number>>();
  for (const f of m.faces)
    f.forEach((a, i) => {
      const b = f[(i + 1) % f.length];
      if (!keys.has(edgeKey(a, b))) return;
      if (f.length !== 4) throw Error("Slide requires adjacent quads.");
      for (const [v, w] of [
        [a, f[(i + 3) % 4]],
        [b, f[(i + 2) % 4]],
      ]) {
        if (selected.has(w)) continue;
        if (!rails.has(v)) rails.set(v, new Set());
        rails.get(v)!.add(w);
      }
    });
  const out = cloneMesh(m);
  // Propagate one side of the strip using the winding of adjacent quads.
  const adjacent = new Set(edgeList(m).map((e) => edgeKey(...e)));
  const links = new Map<number, number[]>();
  for (const [a, b] of edges)
    for (const [v, w] of [
      [a, b],
      [b, a],
    ])
      links.set(v, [...(links.get(v) ?? []), w]);
  const side = new Map<number, number>();
  for (const v of selected) {
    const adj = links.get(v)!;
    if (adj.length > 2 || !rails.get(v)?.size) throw Error("Choose a continuous edge strip without branches.");
    if (side.has(v)) continue;
    const queue = [v];
    side.set(v, [...rails.get(v)!][ratio < 0 ? rails.get(v)!.size - 1 : 0]);
    for (const x of queue)
      for (const y of links.get(x)!) {
        if (side.has(y)) continue;
        const z = side.get(x)!;
        const rail = [...(rails.get(y) ?? [])].find((w) => adjacent.has(edgeKey(z, w)));
        if (rail === undefined) throw Error("The selected strip has no matching side rails.");
        side.set(y, rail);
        queue.push(y);
      }
  }
  for (const [v, w] of side) out.pos.splice(v * 3, 3, ...lerp(point(m, v), point(m, w), Math.abs(ratio)));
  return out;
}

export function shrinkwrap(m: PolyMesh, target: PolyMesh, strength: number, offset: number) {
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(target.pos, 3));
  geo.setIndex(triangulateMesh(target).faces.flat());
  if (!geo.index?.count) throw Error("Target has no surface.");
  const bvh = new MeshBVH(geo),
    p = new T.Vector3(),
    q = new T.Vector3(),
    tri = new T.Triangle();
  const out = cloneMesh(m);
  for (let i = 0; i < m.pos.length; i += 3) {
    p.fromArray(m.pos, i);
    const hit = bvh.closestPointToPoint(p);
    if (!hit) continue;
    const k = hit.faceIndex * 3;
    [tri.a, tri.b, tri.c].forEach((v, j) => v.fromBufferAttribute(geo.attributes.position, geo.index!.getX(k + j)));
    p.lerp(hit.point.addScaledVector(tri.getNormal(q), offset), strength).toArray(out.pos, i);
  }
  geo.dispose();
  return out;
}

export type GeoNode = {
  kind: "cube" | "sphere" | "translate" | "array" | "twist" | "noise" | "join" | "path";
  input: number;
  second: number;
  value: number;
  delta: Vec3;
  points?: Vec3[];
};
export const initialPath: Vec3[] = [
  [-2, 0, 0],
  [-1, 2, 0],
  [1, -2, 0],
  [2, 0, 0],
];
export function geometryGraph(base: PolyMesh, nodes: GeoNode[], output: number) {
  if (nodes.length > 32) throw Error("Use at most 32 nodes.");
  const results = new Map<number, PolyMesh>([[0, base]]);
  let budget = 800000;
  function evaluate(i: number): PolyMesh {
    if (results.has(i)) return results.get(i)!;
    const node = nodes[i - 1];
    if (!node || node.input >= i || node.second >= i) throw Error("Connect nodes to earlier outputs.");
    const { kind, value, delta } = node;
    const n = Math.max(0.001, Math.abs(value));
    let m: PolyMesh;
    if (kind === "cube") m = createCube(n, n, n);
    else if (kind === "sphere") m = createSphere(n);
    else if (kind === "path") {
      const path = new T.CubicBezierCurve3(
        ...((node.points ?? initialPath).map((p) => new T.Vector3(...p)) as [
          T.Vector3,
          T.Vector3,
          T.Vector3,
          T.Vector3,
        ]),
      );
      const tube = new T.TubeGeometry(path, 48, n, 12);
      m = { pos: [], faces: [], uvs: [] };
      for (let j = 0; j <= 48; j++)
        for (let k = 0; k < 12; k++)
          m.pos.push(...new T.Vector3().fromBufferAttribute(tube.attributes.position, j * 13 + k).toArray());
      for (let j = 0; j < 48; j++)
        for (let k = 0; k < 12; k++) {
          const a = j * 12 + k,
            b = j * 12 + ((k + 1) % 12);
          m.faces.push([a, b, b + 12, a + 12]);
          m.uvs!.push([
            [j / 48, k / 12],
            [j / 48, (k + 1) / 12],
            [(j + 1) / 48, (k + 1) / 12],
            [(j + 1) / 48, k / 12],
          ]);
        }
      tube.dispose();
    } else {
      const src = evaluate(node.input);
      const second = kind === "join" ? evaluate(node.second) : null;
      const count = kind === "array" ? Math.min(30, Math.max(1, Math.floor(n))) : 1;
      if ((src.pos.length * count + (second?.pos.length ?? 0)) / 3 > Math.min(400000, budget))
        throw Error("Reduce the graph size.");
      if (kind === "join") m = joinMeshes([src, second!]);
      else if (kind === "array") m = arrayMesh(src, count, delta);
      else if (kind === "translate") m = { ...src, pos: src.pos.map((x, j) => x + delta[j % 3]) };
      else if (kind === "twist") m = simpleDeform(src, "twist", value, 1);
      else m = displace(src, value, 2);
    }
    const err = validateMesh(m);
    if (err) throw Error(err);
    budget -= m.pos.length / 3;
    results.set(i, m);
    return m;
  }
  return evaluate(output);
}

// Interpolate matched boundary sections and scale intermediate rings
// about their own centroids. The original end loops stay welded.
export function loft(m: PolyMesh, edges: Edge[], twist: number, steps: number, bulge: number) {
  if (
    !Number.isInteger(steps) ||
    steps < 1 ||
    steps > 48 ||
    !Number.isInteger(twist) ||
    !Number.isFinite(bulge) ||
    Math.abs(bulge) > 0.95
  )
    throw Error("Use 1–48 sections, whole twist and a profile within ±95%.");
  const linked = bridge(m, edges, twist),
    bands = linked.faces.slice(m.faces.length);
  const out = cloneMesh(m),
    n = bands.length;
  if (m.pos.length / 3 + n * (steps - 1) > 400000) throw Error("Reduce loft sections.");
  let row = bands.map((f) => f[1]);
  for (let j = 1; j <= steps; j++) {
    const t = j / steps;
    const positions = bands.map((f) => new T.Vector3(...lerp(point(m, f[1]), point(m, f[2]), t)));
    const center = positions.reduce((p, q) => p.add(q), new T.Vector3()).multiplyScalar(1 / n);
    const next = bands.map((f, i) => {
      if (j === steps) return f[2];
      const p = positions[i]
        .sub(center)
        .multiplyScalar(1 + bulge * Math.sin(t * Math.PI))
        .add(center);
      out.pos.push(...p.toArray());
      if (out.mask && m.mask) out.mask.push(m.mask[f[1]] * (1 - t) + m.mask[f[2]] * t);
      return out.pos.length / 3 - 1;
    });
    row.forEach((v, i) => {
      const k = (i + 1) % n;
      out.faces.push([row[k], v, next[i], next[k]]);
      out.uvs?.push([
        [(i + 1) / n, (j - 1) / steps],
        [i / n, (j - 1) / steps],
        [i / n, t],
        [(i + 1) / n, t],
      ]);
    });
    row = next;
  }
  return out;
}
