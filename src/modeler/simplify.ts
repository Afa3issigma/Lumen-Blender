import { MeshoptSimplifier as opt } from "meshoptimizer";
import { triangulateMesh, validateMesh, type PolyMesh } from "./mesh";
// Treat UV splits as separate corners. Keep boundaries fixed to avoid cracks.
export async function simplify(mesh: PolyMesh, ratios: number[]) {
  await opt.ready;
  const tri = triangulateMesh(mesh),
    original: number[] = [],
    pos: number[] = [],
    uv: number[] = [],
    indices: number[] = [],
    ids = new Map<string, number>();
  tri.faces.forEach((f, i) =>
    f.forEach((v, j) => {
      const pair = tri.uvs?.[i]?.[j] ?? [0, 0],
        key = [v, ...pair].join("/");
      if (!ids.has(key)) {
        ids.set(key, ids.size);
        original.push(v);
        pos.push(...tri.pos.slice(v * 3, v * 3 + 3));
        uv.push(...pair);
      }
      indices.push(ids.get(key)!);
    }),
  );
  const vertices = new Float32Array(pos),
    attributes = new Float32Array(uv),
    input = new Uint32Array(indices);
  let previous = indices.length;
  const levels: PolyMesh[] = [];
  for (const ratio of ratios) {
    const target = Math.max(12, Math.floor((indices.length * ratio) / 3) * 3);
    if (target >= previous) continue;
    const [out] = opt.simplifyWithAttributes(input, vertices, 3, attributes, 2, [0.2, 0.2], null, target, 0.08, [
      "LockBorder",
    ]);
    if (out.length >= previous || out.length < 12) continue;
    const result: PolyMesh = { pos: [], faces: [], uvs: mesh.uvs ? [] : undefined, normalWeight: mesh.normalWeight };
    const used = new Map<number, number>();
    for (let i = 0; i < out.length; i += 3) {
      const face = Array.from(out.slice(i, i + 3));
      result.faces.push(
        face.map((k) => {
          if (!used.has(original[k])) {
            used.set(original[k], used.size);
            result.pos.push(...pos.slice(3 * k, 3 * k + 3));
          }
          return used.get(original[k])!;
        }),
      );
      result.uvs?.push(face.map((k) => uv.slice(2 * k, 2 * k + 2)));
    }
    const error = validateMesh(result);
    if (error) throw Error(error);
    levels.push(result);
    previous = out.length;
  }
  return levels;
}
