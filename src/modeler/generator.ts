import { createCube, createPlane } from "./primitives";
import { joinMeshes, boxUnwrap, type PolyMesh } from "./mesh";
import { uid, type Doc } from "./types";
export const recipes = {
  terrain: { count: 40, width: 7, height: 1.4, detail: 4, seed: 7 },
  skyline: { count: 7, width: 6, height: 3, detail: 3, seed: 17 },
  vessel: { count: 48, width: 2, height: 3, detail: 8, seed: 4 },
  spiral: { count: 24, width: 3, height: 4, detail: 2, seed: 0 },
};
export type Kind = keyof typeof recipes;
export type Recipe = { kind: Kind; count: number; width: number; height: number; detail: number; seed: number };
export function generate({ kind, count: n, width: w, height: h, detail: d, seed }: Recipe): PolyMesh {
  if (
    !Object.hasOwn(recipes, kind) ||
    ![w, h, n, d, seed].every(Number.isFinite) ||
    w <= 0 ||
    h <= 0 ||
    !Number.isInteger(n) ||
    n < 3 ||
    n > (kind === "skyline" ? 32 : 64) ||
    d < 1 ||
    d > 16
  )
    throw Error("Check generator dimensions and resolution.");
  const hash = (x: number, z: number) => {
    let a = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(seed, 1442695041);
    a = Math.imul(a ^ (a >>> 13), 1274126177);
    return ((a ^ (a >>> 16)) >>> 0) / 4294967296;
  };
  const mix = (a: number, b: number, t: number) => a + (b - a) * t * t * (3 - 2 * t);
  function noise(x: number, z: number) {
    const i = Math.floor(x),
      j = Math.floor(z);
    return mix(mix(hash(i, j), hash(i + 1, j), x - i), mix(hash(i, j + 1), hash(i + 1, j + 1), x - i), z - j);
  }
  if (kind === "terrain") {
    const m = createPlane(w, w, n);
    for (let i = 0; i < m.pos.length; i += 3) {
      const x = m.pos[i] / w,
        z = m.pos[i + 2] / w;
      let y = 0;
      for (let k = 1; k <= 16; k *= 2) y += (noise(x * d * k, z * d * k) - 0.5) / k;
      m.pos[i + 1] = y * h;
    }
    m.faces.forEach((f) => f.reverse());
    m.uvs = m.faces.map((f) => f.map((i) => [0.5 + m.pos[3 * i] / w, 0.5 + m.pos[3 * i + 2] / w]));
    return m;
  }
  if (kind === "vessel") {
    const m: PolyMesh = { pos: [], faces: [], uvs: [] };
    const rings = 32;
    for (let j = 0; j <= rings; j++)
      for (let i = 0; i < n; i++) {
        const t = j / rings,
          a = (i * 2 * Math.PI) / n,
          b = 0.45 + 0.38 * Math.sin(Math.PI * t) + 0.11 * Math.cos(t * 8 + seed);
        const r = 0.5 * w * b * (1 + 0.075 * Math.cos(d * a + 3 * t));
        m.pos.push(r * Math.cos(a), t * h, r * Math.sin(a));
        if (j === rings) continue;
        const p = j * n + i,
          q = j * n + ((i + 1) % n);
        m.faces.push([p, p + n, q + n, q]);
        m.uvs!.push([
          [i / n, t],
          [i / n, t + 1 / rings],
          [(i + 1) / n, t + 1 / rings],
          [(i + 1) / n, t],
        ]);
      }
    const bottom = Array.from({ length: n }, (_, i) => i);
    m.faces.push(bottom);
    m.uvs!.push(bottom.map((i) => [0.5 + m.pos[i * 3] / w, 0.5 + m.pos[i * 3 + 2] / w]));
    return m;
  }
  const parts: PolyMesh[] = [];
  function block(x: number, y: number, z: number, width: number, height: number, depth: number, a = 0) {
    const m = createCube(width, height, depth),
      c = Math.cos(a),
      s = Math.sin(a);
    for (let i = 0; i < m.pos.length; i += 3) {
      const u = m.pos[i],
        v = m.pos[i + 2];
      m.pos[i] = x + u * c - v * s;
      m.pos[i + 1] += y;
      m.pos[i + 2] = z + u * s + v * c;
    }
    parts.push(m);
  }
  if (kind === "skyline") {
    const step = w / n;
    for (let i = 0; i < n; i++)
      for (let j = 0; j < n; j++) {
        const x = (i - (n - 1) / 2) * step,
          z = (j - (n - 1) / 2) * step;
        const y = h * (0.08 + 0.92 * hash(i, j) * Math.exp((-d * (x * x + z * z)) / (w * w)));
        const side = step * (0.54 + 0.32 * hash(j + 5, i));
        block(x, y / 2, z, side, y, side);
        if (hash(i + 19, j) > 0.45) block(x, y + 0.025 * h, z, side * 0.55, h * 0.05, side * 0.55);
      }
  } else {
    for (let i = 0; i < n; i++) {
      const a = (i * d * 2 * Math.PI) / n + (seed * Math.PI) / 180;
      block(
        0.28 * w * Math.cos(a),
        (h * (i + 0.5)) / n,
        0.28 * w * Math.sin(a),
        0.44 * w,
        h / n,
        Math.min(w * 0.4, (w * 1.95 * d) / n),
        a,
      );
    }
  }
  return boxUnwrap(joinMeshes(parts));
}
export function addGenerated(doc: Doc, kind: Kind) {
  const id = uid("obj"),
    geometryId = uid("geo"),
    name = kind[0].toUpperCase() + kind.slice(1);
  doc.geometries[geometryId] = { mesh: createCube(), rev: 1 };
  doc.objects.unshift({
    id,
    name,
    kind: "mesh",
    parentId: null,
    geometryId,
    materialId: doc.materials[0]?.id,
    position: [...doc.cursor],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    locked: false,
    visible: true,
    smooth: kind === "terrain" || kind === "vessel",
    keyframes: [],
    modifiers: [
      {
        id: uid("mod"),
        type: "geometry",
        enabled: true,
        name: "Generator · " + name,
        recipe: { kind, ...recipes[kind] },
      },
    ],
  });
  return id;
}
