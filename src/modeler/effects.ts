import { Vector3, Triangle } from "three";
import { uid, type Doc, type SceneObject, type Vec3 } from "./types";
import { triangulateMesh, type PolyMesh } from "./mesh";

function generator(seed: number) {
  let x = seed >>> 0;
  return () => {
    x = (Math.imul(1664525, x) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}
export function fur(mesh: PolyMesh, count: number, length: number, radius: number, seed: number) {
  const random = generator(seed),
    out: PolyMesh = { pos: [], faces: [] };
  let area = 0;
  const triangles = triangulateMesh(mesh).faces.map((face) => {
    const tri = new Triangle(...face.map((i) => new Vector3().fromArray(mesh.pos, i * 3)));
    area += tri.getArea();
    return { tri, area };
  });
  if (!area || count < 1 || count > 5000 || radius <= 0 || length <= 0)
    throw Error("Use a surface with area, 1–5000 strands and positive dimensions.");
  for (let i = 0; i < count; i++) {
    const choice = random() * area;
    let l = 0,
      r = triangles.length - 1;
    while (l < r) {
      const m = (l + r) >> 1;
      if (triangles[m].area <= choice) l = m + 1;
      else r = m;
    }
    const { a, b, c } = triangles[l].tri,
      s = Math.sqrt(random()),
      t = random();
    const root = a
      .clone()
      .multiplyScalar(1 - s)
      .addScaledVector(b, s * (1 - t))
      .addScaledVector(c, s * t);
    const n = triangles[l].tri.getNormal(new Vector3()),
      u = b.clone().sub(a).normalize(),
      v = n.clone().cross(u);
    const tip = root
      .clone()
      .addScaledVector(n, length * (0.7 + 0.6 * random()))
      .addScaledVector(u, length * (random() - 0.5) * 0.3);
    const start = out.pos.length / 3;
    for (let j = 0; j < 3; j++) {
      const angle = (j * Math.PI * 2) / 3;
      out.pos.push(
        ...root
          .clone()
          .addScaledVector(u, radius * Math.cos(angle))
          .addScaledVector(v, radius * Math.sin(angle))
          .toArray(),
      );
      out.faces.push([start + j, start + ((j + 1) % 3), start + 3]);
    }
    out.pos.push(...tip.toArray());
    out.faces.push([start + 2, start + 1, start]);
  }
  return out;
}
export function generated(doc: Doc, source: SceneObject, name: string, mesh: PolyMesh, frames?: number[][]) {
  const geometryId = uid("geo");
  const obj: SceneObject = {
    id: uid("obj"),
    geometryId,
    kind: "mesh",
    name,
    materialId: source.materialId,
    parentId: frames ? null : source.id,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    smooth: true,
    keyframes: [],
    modifiers: [],
  };
  if (frames) obj.cache = { clip: "Timeline", start: doc.settings.frameStart, rev: 1, frames };
  doc.geometries[geometryId] = { mesh, rev: 1 };
  doc.objects.push(obj);
  return obj;
}
export type Emitter = { fluid: boolean; count: number; radius: number; velocity: Vec3; seed: number; origin: Vec3 };
export function particles({ fluid, count, radius, velocity, seed, origin }: Emitter, settings: Doc["settings"]) {
  const { frameStart, frameEnd, fps, gravity = -9.81, wind = [0, 0, 0], floor = 0 } = settings;
  const size = frameEnd - frameStart + 1;
  if (
    count < 1 ||
    count > 216 ||
    size < 2 ||
    size > 600 ||
    count * size > 25000 ||
    radius < 0.01 ||
    fps < 1 ||
    fps > 240
  )
    throw Error("Use 1–216 particles, 2–600 frames and up to 25,000 particle frames.");
  const random = generator(seed),
    side = Math.ceil(Math.cbrt(count));
  const p: Vector3[] = [],
    v: Vector3[] = [],
    frames: number[][] = [],
    faces: number[][] = [];
  for (let i = 0; i < count; i++) {
    const x = i % side,
      y = Math.floor(i / side) % side,
      z = Math.floor(i / (side * side));
    const pos = new Vector3(x - (side - 1) / 2, y, z - (side - 1) / 2)
      .multiplyScalar(radius * 2)
      .add(new Vector3(...origin));
    pos.y = Math.max(floor + radius * (1 + 2 * y), pos.y);
    p.push(pos);
    v.push(
      new Vector3(...velocity).addScaledVector(
        new Vector3(random() - 0.5, random() - 0.5, random() - 0.5),
        fluid ? 0.08 : 5,
      ),
    );
    for (const f of [
      [0, 2, 4],
      [2, 1, 4],
      [1, 3, 4],
      [3, 0, 4],
      [2, 0, 5],
      [1, 2, 5],
      [3, 1, 5],
      [0, 3, 5],
    ])
      faces.push(f.map((n) => n + 6 * i));
  }
  const g = new Vector3(...wind);
  g.y += gravity;
  const sub = Math.ceil(90 / fps),
    dt = 1 / (sub * fps),
    h = radius * 4;
  const d = new Vector3(),
    dv = new Vector3();
  for (let f = 0; f < size; f++) {
    if (f)
      for (let step = 0; step < sub; step++) {
        for (let i = 0; i < count; i++) {
          v[i].addScaledVector(g, dt);
          p[i].addScaledVector(v[i], dt);
        }
        if (fluid) {
          // Double density relaxation. Each pair receives equal and opposite pressure
          // corrections, with viscosity damping relative motion within the kernel.
          const old = p.map((a) => a.clone());
          const density = new Float64Array(count),
            near = new Float64Array(count);
          const pairs: number[] = [];
          for (let i = 0; i < count; i++)
            for (let j = 0; j < i; j++) {
              const r2 = p[i].distanceToSquared(p[j]);
              if (r2 >= h * h) continue;
              const w = 1 - Math.sqrt(r2) / h;
              density[i] += w * w;
              density[j] += w * w;
              near[i] += w ** 3;
              near[j] += w ** 3;
              pairs.push(i, j, w);
            }
          for (let k = 0; k < pairs.length; k += 3) {
            const i = pairs[k],
              j = pairs[k + 1],
              w = pairs[k + 2];
            const pressure = (density[i] + density[j] - 3) * w + (near[i] + near[j]) * w * w * 2;
            const shift = Math.min(0.15, Math.max(-0.03, pressure * dt * dt * 90)) * h;
            d.subVectors(old[i], old[j]).normalize();
            p[i].addScaledVector(d, shift);
            p[j].addScaledVector(d, -shift);
            dv.subVectors(v[j], v[i]).multiplyScalar(w * 0.025);
            v[i].add(dv);
            v[j].sub(dv);
          }
          for (let i = 0; i < count; i++) v[i].addScaledVector(d.subVectors(p[i], old[i]), 1 / dt);
        }
        for (let i = 0; i < count; i++)
          if (p[i].y < floor + radius) {
            p[i].y = floor + radius;
            v[i].y = Math.abs(v[i].y) * (fluid ? 0.04 : 0.45);
            v[i].x *= 0.96;
            v[i].z *= 0.96;
          }
      }
    const frame: number[] = [];
    for (const { x, y, z } of p)
      frame.push(
        x + radius,
        y,
        z,
        x - radius,
        y,
        z,
        x,
        y + radius,
        z,
        x,
        y - radius,
        z,
        x,
        y,
        z + radius,
        x,
        y,
        z - radius,
      );
    if (!frame.every(Number.isFinite)) throw Error("Reduce particle forces.");
    frames.push(frame);
  }
  return { mesh: { pos: frames[0].slice(), faces }, frames };
}
