import { edgeKey, faceNormal, type PolyMesh } from "./mesh";

function projection(mesh: PolyMesh, f: number[]) {
  const n = faceNormal(mesh, f);
  const d = n.map(Math.abs),
    axis = d.indexOf(Math.max(...d));
  return axis * 2 + (n[axis] < 0 ? 1 : 0);
}
export function islands(mesh: PolyMesh, project = false) {
  const parent = mesh.faces.map((_, i) => i);
  const seams = new Set(mesh.seams);
  const root = (i: number) => {
    while (i !== parent[i]) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const edges = new Map<string, number>();
  mesh.faces.forEach((f, i) => {
    const plane = project ? projection(mesh, f) : 0;
    f.forEach((a, j) => {
      const k = (j + 1) % f.length,
        b = f[k],
        key = edgeKey(a, b);
      if (seams.has(key)) return;
      const uv = mesh.uvs?.[i];
      const sig = project
        ? plane
        : !uv
          ? ""
          : (a < b ? [uv[j], uv[k]] : [uv[k], uv[j]])
              .flat()
              .map((v) => v.toFixed(6))
              .join(",");
      const id = key + "/" + sig,
        prev = edges.get(id);
      if (prev === undefined) edges.set(id, i);
      else parent[root(i)] = root(prev);
    });
  });
  const groups = new Map<number, number[]>();
  parent.forEach((_, i) => {
    const r = root(i);
    if (!groups.has(r)) groups.set(r, []);
    groups.get(r)!.push(i);
  });
  return [...groups.values()];
}
export function unwrap(mesh: PolyMesh) {
  const groups = islands(mesh, true),
    columns = Math.ceil(Math.sqrt(groups.length));
  const uvs: number[][][] = mesh.faces.map((f) => {
    const plane = projection(mesh, f),
      a = plane >> 1;
    return f.map((i) => [mesh.pos[3 * i + ((a + 1) % 3)] * (plane % 2 ? -1 : 1), mesh.pos[3 * i + ((a + 2) % 3)]]);
  });
  groups.forEach((group, i) => {
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity;
    for (const fi of group)
      for (const [x, y] of uvs[fi]) {
        x0 = Math.min(x0, x);
        y0 = Math.min(y0, y);
        x1 = Math.max(x1, x);
        y1 = Math.max(y1, y);
      }
    const scale = 0.94 / Math.max(1e-9, x1 - x0, y1 - y0);
    for (const fi of group)
      for (const p of uvs[fi]) {
        p[0] = ((i % columns) + 0.5 + (p[0] - (x1 + x0) / 2) * scale) / columns;
        p[1] = (Math.floor(i / columns) + 0.5 + (p[1] - (y1 + y0) / 2) * scale) / columns;
      }
  });
  return { ...mesh, uvs };
}
export function transformUV(m: PolyMesh, faces: number[], dx: number, dy: number, angle = 0, scale = 1) {
  if (!m.uvs || !faces.length) return m;
  let cx = 0,
    cy = 0,
    n = 0;
  for (const i of faces)
    for (const [u, v] of m.uvs[i]) {
      cx += u;
      cy += v;
      n++;
    }
  cx /= n;
  cy /= n;
  const c = Math.cos(angle) * scale,
    s = Math.sin(angle) * scale;
  const uvs = m.uvs.slice();
  for (const i of faces)
    uvs[i] = uvs[i].map(([u, v]) => [cx + dx + (u - cx) * c - (v - cy) * s, cy + dy + (u - cx) * s + (v - cy) * c]);
  return { ...m, uvs };
}
