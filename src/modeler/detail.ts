import { edgeKey, cloneMesh, type PolyMesh } from "./mesh";
import { Vector3, Triangle } from "three";
import type { GeoAsset } from "./types";

export type Detail = { coarse: PolyMesh; fine: PolyMesh; origins: number[][]; atFine: boolean };
export type Layer = { name: string; delta: number[]; amount: number };

export function refine(mesh: PolyMesh, center?: Vector3, radius = 0, maxEdge = 0) {
  const pos = mesh.pos.slice(),
    mask = mesh.mask?.slice(),
    origins: number[][] = [];
  const faces: number[][] = [],
    uvs = mesh.uvs ? ([] as number[][][]) : undefined;
  const split = new Map<string, number>(),
    tri = new Triangle(),
    nearest = new Vector3();
  const v = (i: number) => new Vector3().fromArray(mesh.pos, 3 * i);
  const add = (ids: number[]) => {
    const i = pos.length / 3;
    if (i >= 400000) throw Error("Detail would exceed 400,000 vertices.");
    origins.push(ids);
    for (let d = 0; d < 3; d++) pos.push(ids.reduce((n, j) => n + mesh.pos[j * 3 + d], 0) / ids.length);
    if (mask) mask.push(ids.reduce((n, j) => n + mask[j], 0) / ids.length);
    return i;
  };
  for (const f of mesh.faces) {
    if (center) {
      let near = false;
      for (let i = 1; i < f.length - 1 && !near; i++) {
        tri.set(v(f[0]), v(f[i]), v(f[i + 1]));
        near = tri.closestPointToPoint(center, nearest).distanceTo(center) < radius;
      }
      if (!near) continue;
    }
    f.forEach((a, j) => {
      const b = f[(j + 1) % f.length],
        key = edgeKey(a, b);
      if (!split.has(key) && (!center || v(a).distanceTo(v(b)) > maxEdge)) split.set(key, add([a, b]));
    });
  }
  if (!split.size) return { mesh, origins };
  mesh.faces.forEach((f, i) => {
    const loop = mesh.uvs?.[i];
    const mid = f.map((a, j) => split.get(edgeKey(a, f[(j + 1) % f.length])));
    if (mid.every((x) => x === undefined)) {
      faces.push(f);
      if (loop) uvs?.push(loop);
      return;
    }
    const c = add(f);
    const uvCenter = loop && [0, 1].map((d) => loop.reduce((n, p) => n + p[d], 0) / loop.length);
    const uvMid = loop?.map((p, j) => p.map((x, d) => (x + loop[(j + 1) % f.length][d]) / 2));
    f.forEach((a, j) => {
      const k = (j + 1) % f.length,
        prev = (j + f.length - 1) % f.length;
      if (!center) {
        faces.push([a, mid[j]!, c, mid[prev]!]);
        if (loop) uvs?.push([loop[j], uvMid![j], uvCenter!, uvMid![prev]!]);
      } else if (mid[j] === undefined) {
        faces.push([a, f[k], c]);
        if (loop) uvs?.push([loop[j], loop[k], uvCenter!]);
      } else {
        faces.push([a, mid[j]!, c], [mid[j]!, f[k], c]);
        if (loop) uvs?.push([loop[j], uvMid![j], uvCenter!], [uvMid![j], loop[k], uvCenter!]);
      }
    });
  });
  const seams = mesh.seams?.flatMap((key) => {
    const p = split.get(key);
    if (p === undefined) return [key];
    const [a, b] = key.split(":").map(Number);
    return [edgeKey(a, p), edgeKey(p, b)];
  });
  return { mesh: { pos, faces, uvs, mask, seams }, origins };
}

export function switchDetail(asset: GeoAsset) {
  if (asset.layers?.length) throw Error("Merge sculpt layers before changing levels.");
  const d = asset.detail;
  if (!d) {
    const { mesh, origins } = refine(asset.mesh);
    asset.detail = { coarse: asset.mesh, fine: mesh, origins, atFine: true };
    asset.mesh = mesh;
  } else if (d.atFine) {
    d.fine = asset.mesh;
    asset.mesh = cloneMesh(d.coarse);
    d.atFine = false;
  } else {
    const deltas = asset.mesh.pos.map((x, i) => x - d.coarse.pos[i]);
    for (const ids of d.origins)
      for (let j = 0; j < 3; j++) deltas.push(ids.reduce((n, id) => n + deltas[id * 3 + j], 0) / ids.length);
    if (deltas.length !== d.fine.pos.length) throw Error("Topology changed across levels.");
    d.fine.pos = d.fine.pos.map((x, i) => x + deltas[i]);
    d.coarse = asset.mesh;
    asset.mesh = d.fine;
    d.atFine = true;
  }
  asset.rev++;
}

export function layerAmount(asset: GeoAsset, index: number, amount: number) {
  const layer = asset.layers![index];
  asset.mesh.pos = asset.mesh.pos.map((x, i) => x + layer.delta[i] * (amount - layer.amount));
  layer.amount = amount;
  asset.rev++;
}
