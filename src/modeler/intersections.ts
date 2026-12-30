import { Box3, Matrix4, Vector3 } from "three";
import { objectMatrixElements } from "./evaluate";
import { ancestors } from "./hierarchy";
import type { Doc } from "./types";

type Part = { id: string; name: string; face: number; points: Vector3[]; normal: Vector3; box: Box3 };
export type Finding = { id: string; name: string; faces: number[]; kind: string };

// Positive area on every in-plane separating axis excludes shared borders.
function overlaps(a: Part, b: Part, eps: number) {
  for (const { points } of [a, b])
    for (let i = 0; i < 3; i++) {
      const axis = points[i]
        .clone()
        .sub(points[(i + 1) % 3])
        .cross(a.normal)
        .normalize();
      const x = a.points.map((p) => p.dot(axis)),
        y = b.points.map((p) => p.dot(axis));
      if (Math.min(Math.max(...x), Math.max(...y)) - Math.max(Math.min(...x), Math.min(...y)) <= eps) return false;
    }
  return true;
}

// Intersect each triangle with the other plane, then compare intervals on their common line.
function interval(a: Part, distances: number[], axis: Vector3, eps: number) {
  const hits: number[] = [];
  for (let i = 0; i < 3; i++) {
    const j = (i + 1) % 3,
      d = distances[i],
      e = distances[j];
    if (Math.abs(d) <= eps) hits.push(a.points[i].dot(axis));
    else if (Math.abs(e) > eps && d * e < 0)
      hits.push(
        a.points[i]
          .clone()
          .lerp(a.points[j], d / (d - e))
          .dot(axis),
      );
  }
  return [Math.min(...hits), Math.max(...hits)];
}

function contact(a: Part, b: Part) {
  const eps = 1e-7 * Math.min(a.box.getSize(new Vector3()).length(), b.box.getSize(new Vector3()).length());
  const distances = (p: Part, q: Part) => p.points.map((v) => v.clone().sub(q.points[0]).dot(q.normal));
  const x = distances(a, b),
    y = distances(b, a);
  if ([...x, ...y].every((n) => Math.abs(n) <= eps)) return overlaps(a, b, eps) ? "coplanar overlap" : null;
  const crosses = (d: number[]) => Math.min(...d) < -eps && Math.max(...d) > eps;
  if (!crosses(x) && !crosses(y)) return null;
  const axis = a.normal.clone().cross(b.normal).normalize();
  const [lo, hi] = interval(a, x, axis, eps),
    [l, h] = interval(b, y, axis, eps);
  return Math.min(hi, h) - Math.max(lo, l) > eps ? "intersection" : null;
}

export function scanSurfaces(doc: Doc) {
  const parts: Part[] = [];
  const objects = new Map(doc.objects.map((o) => [o.id, o]));
  for (const o of doc.objects) {
    if (!o.visible || !o.geometryId || ancestors(o, objects).some((p) => !p.visible)) continue;
    const mesh = doc.geometries[o.geometryId]?.mesh;
    if (!mesh) throw Error("Repair missing geometry first.");
    const matrix = new Matrix4().fromArray(objectMatrixElements(o, doc));
    const vertex = (v: number) => new Vector3().fromArray(mesh.pos, 3 * v).applyMatrix4(matrix);
    mesh.faces.forEach((face, index) => {
      for (let i = 1; i < face.length - 1; i++) {
        if (parts.length >= 100000) throw Error("Hide meshes to scan up to 100,000 triangles.");
        const points = [vertex(face[0]), vertex(face[i]), vertex(face[i + 1])];
        const normal = points[1].clone().sub(points[0]).cross(points[2].clone().sub(points[0])).normalize();
        if (normal.lengthSq())
          parts.push({
            id: o.id,
            name: o.name,
            face: index,
            points,
            normal,
            box: new Box3().setFromPoints(points),
          });
      }
    });
  }
  const result = new Map<string, { row: Finding; indices: Set<number> }>();
  parts.sort((a, b) => a.box.min.x - b.box.min.x);
  let comparisons = 0;
  for (let i = 0; i < parts.length; i++) {
    const a = parts[i];
    for (let j = i + 1; j < parts.length && parts[j].box.min.x <= a.box.max.x; j++) {
      if (++comparisons > 12000000) throw Error("Too many nearby faces. Hide some objects and scan again.");
      const b = parts[j];
      if ((a.id === b.id && a.face === b.face) || !a.box.intersectsBox(b.box)) continue;
      const kind = contact(a, b);
      if (!kind) continue;
      for (const { id, name, face } of [a, b]) {
        const key = id + "/" + kind;
        if (!result.has(key)) result.set(key, { row: { id, name, kind, faces: [] }, indices: new Set() });
        result.get(key)!.indices.add(face);
      }
    }
  }
  return Array.from(result.values(), ({ row, indices }) => ({
    ...row,
    faces: [...indices].sort((a, b) => a - b),
  }));
}
