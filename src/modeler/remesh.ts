import * as T from "three";
import { MeshBVH } from "three-mesh-bvh";
import { laplacianSmooth, triangulateMesh, type PolyMesh, edgeKey } from "./mesh";

// Cast one scanline per Y/Z column. Each inside/outside transition emits a quad.
export function voxelRemesh(mesh: PolyMesh, resolution: number): PolyMesh {
  const size = Math.max(6, Math.min(56, Math.round(resolution)));
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(mesh.pos, 3));
  geo.setIndex(triangulateMesh(mesh).faces.flat());
  if (!geo.index?.count) throw Error("Choose a closed solid.");
  const bvh = new MeshBVH(geo),
    box = bvh.getBoundingBox(new T.Box3());
  const ext = box.getSize(new T.Vector3()),
    step = Math.max(ext.x, ext.y, ext.z) / size;
  if (!step || Math.min(ext.x, ext.y, ext.z) < step) throw Error("The shape is too thin for this resolution.");
  const origin = box.getCenter(new T.Vector3()).addScalar((-step * size) / 2);
  const ray = new T.Ray(new T.Vector3(), new T.Vector3(1, 0, 0));
  const cells = new Uint8Array(size ** 3);
  const inside = (x: number, y: number, z: number) =>
    x >= 0 && y >= 0 && z >= 0 && x < size && y < size && z < size && cells[x + size * (y + size * z)] === 1;
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++) {
      ray.origin
        .set(-1, y + 0.50001, z + 0.50003)
        .multiplyScalar(step)
        .add(origin);
      const crossings = bvh
        .raycast(ray, T.DoubleSide)
        .map((h) => h.distance / step - 1)
        .sort((a, b) => a - b)
        .filter((a, i, list) => !i || a - list[i - 1] > 1e-6);
      if (crossings.length % 2) throw Error("Open surface detected. Close holes before remeshing.");
      let k = 0;
      for (let x = 0; x < size; x++) {
        while (k < crossings.length && crossings[k] < x + 0.5) k++;
        cells[x + size * (y + size * z)] = k % 2;
      }
    }
  const ids = new Map<string, number>(),
    pos: number[] = [],
    faces: number[][] = [];
  function index(p: number[]) {
    const key = p.join(",");
    if (!ids.has(key)) {
      ids.set(key, pos.length / 3);
      pos.push(origin.x + p[0] * step, origin.y + p[1] * step, origin.z + p[2] * step);
    }
    return ids.get(key)!;
  }
  for (let z = 0; z < size; z++)
    for (let y = 0; y < size; y++)
      for (let x = 0; x < size; x++) {
        if (!inside(x, y, z)) continue;
        for (let d = 0; d < 3; d++)
          for (const sign of [-1, 1]) {
            const p = [x, y, z];
            p[d] += sign;
            if (inside(p[0], p[1], p[2])) continue;
            if (sign < 0) p[d]++;
            const face = [
              [0, 0],
              [1, 0],
              [1, 1],
              [0, 1],
            ].map(([a, b]) => {
              const q = [...p];
              q[(d + 1) % 3] += a;
              q[(d + 2) % 3] += b;
              return index(q);
            });
            faces.push(sign > 0 ? face : face.reverse());
            if (faces.length > 120000) throw Error("Reduce remesh resolution.");
          }
      }
  if (!faces.length) throw Error("No interior found.");
  const counts = new Map<string, number>();
  for (const f of faces)
    f.forEach((v, k) => {
      const e = edgeKey(v, f[(k + 1) % 4]);
      counts.set(e, (counts.get(e) ?? 0) + 1);
    });
  if ([...counts.values()].some((n) => n !== 2)) throw Error("Ambiguous voxel edges. Try another resolution.");
  geo.dispose();
  return laplacianSmooth({ pos, faces }, null, 0.5, 3);
}
