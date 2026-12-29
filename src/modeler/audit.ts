import { Vector3 } from "three";
import { edgeKey, type PolyMesh } from "./mesh";

// Propagate relative winding along shared edges. Only closed, orientable components
// have an unambiguous signed volume, so leave open surfaces untouched.
export function auditSurface(m: PolyMesh) {
  const edges = new Map<string, { face: number; forward: boolean }[]>();
  const signatures = new Set<string>(),
    coincident: number[] = [],
    degenerate: number[] = [],
    inward: number[] = [];
  const a = new Vector3(),
    b = new Vector3(),
    c = new Vector3(),
    normal = new Vector3();
  const vertices = Array.from({ length: m.pos.length / 3 }, (_, i) => m.pos.slice(3 * i, 3 * i + 3).join(","));
  const volumes = m.faces.map((f, face) => {
    const key = f
      .map((i) => vertices[i])
      .sort()
      .join("/");
    if (signatures.has(key)) coincident.push(face);
    signatures.add(key);
    let volume = 0;
    normal.set(0, 0, 0);
    f.forEach((v, i) => {
      const w = f[(i + 1) % f.length],
        edge = edgeKey(v, w);
      if (!edges.has(edge)) edges.set(edge, []);
      edges.get(edge)!.push({ face, forward: v < w });
    });
    a.fromArray(m.pos, 3 * f[0]);
    for (let j = 1; j + 1 < f.length; j++) {
      b.fromArray(m.pos, 3 * f[j]);
      c.fromArray(m.pos, 3 * f[j + 1]);
      b.sub(a).cross(c.sub(a));
      normal.add(b);
      volume += a.dot(b);
    }
    if (normal.lengthSq() < 1e-24) degenerate.push(face);
    return volume;
  });
  const directions = new Int8Array(m.faces.length);
  let open = 0;
  for (const pair of edges.values()) if (pair.length === 1) open++;
  for (let start = 0; start < m.faces.length; start++) {
    if (directions[start]) continue;
    const connected = [start];
    directions[start] = 1;
    let closed = true,
      volume = 0;
    for (let i = 0; i < connected.length; i++) {
      const fi = connected[i],
        face = m.faces[fi];
      volume += volumes[fi] * directions[fi];
      face.forEach((v, j) => {
        const w = face[(j + 1) % face.length],
          pair = edges.get(edgeKey(v, w))!;
        if (pair.length !== 2) {
          closed = false;
          return;
        }
        const other = pair[0].face === fi ? pair[1] : pair[0];
        const sign = directions[fi] * (other.forward === v < w ? -1 : 1);
        if (!directions[other.face]) {
          directions[other.face] = sign;
          connected.push(other.face);
        } else if (directions[other.face] !== sign) closed = false;
      });
    }
    if (closed && Math.abs(volume) > 1e-15)
      for (const fi of connected) if (volume * directions[fi] < 0) inward.push(fi);
  }
  return { open, coincident, degenerate, inward };
}
