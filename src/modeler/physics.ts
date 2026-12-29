import * as C from "cannon-es";
import * as T from "three";
import { edgeList } from "./mesh";
import type { Doc, Keyframe, Vec3, SceneObject } from "./types";

// Bake in an isolated worker. The document is changed only after the complete solve.
export type Result = { id: string; keys: Keyframe[]; frames?: number[][] };
export function simulate(doc: Doc) {
  const { fps, frameStart, frameEnd, gravity = -9.81, wind = [0, 0, 0], floor = 0 } = doc.settings;
  const count = frameEnd - frameStart + 1;
  const actors = doc.objects.filter((o) => o.body);
  if (!actors.some((o) => o.body!.type !== "static")) throw Error("Assign a moving body first.");
  if (
    !Number.isInteger(count) ||
    count < 2 ||
    count > 1200 ||
    fps < 1 ||
    fps > 240 ||
    actors.length > 128 ||
    actors.length * count > 50000
  )
    throw Error("Use 2–1200 frames, 1–240 fps and at most 128 bodies or 50,000 body frames.");
  const world = new C.World({ gravity: new C.Vec3(0, gravity, 0) });
  world.broadphase = new C.SAPBroadphase(world);
  const ground = new C.Body({
    mass: 0,
    material: new C.Material({ friction: 0.6, restitution: 1 }),
    shape: new C.Plane(),
    position: new C.Vec3(0, floor, 0),
  });
  ground.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
  world.addBody(ground);
  const bodies = new Map<string, C.Body>();
  const record: (() => void)[] = [];
  const output: Result[] = [];
  let vertices = 0;
  for (const o of actors) {
    const cfg = o.body!,
      mesh = doc.geometries[o.geometryId!]?.mesh;
    if (
      !mesh ||
      o.parentId ||
      o.skin ||
      o.jointBinding ||
      o.shapes?.length ||
      o.scale.some((n) => Math.abs(n) < 1e-6) ||
      o.locked
    )
      throw Error(o.name + ": use an unlocked, unparented base mesh without a rig or shape keys.");
    const mat = new C.Material({ friction: 0.4, restitution: cfg.bounce });
    const pos = new T.Vector3(...o.position),
      q = new T.Quaternion().setFromEuler(new T.Euler(...o.rotation));
    const matrix = new T.Matrix4().compose(pos, q, new T.Vector3(...o.scale));
    const result: Result = { id: o.id, keys: [] };
    if (cfg.type !== "static") output.push(result);
    if (cfg.type === "cloth" || cfg.type === "soft") {
      const n = mesh.pos.length / 3;
      vertices += n;
      if (vertices > 1600 || vertices * count > 150000)
        throw Error("Use fewer than 1,601 simulated vertices and at most 150,000 vertex frames.");
      const pins = new Set(cfg.pins);
      const particles = Array.from({ length: n }, (_, i) => {
        const v = new T.Vector3().fromArray(mesh.pos, i * 3).applyMatrix4(matrix);
        const b = new C.Body({
          mass: pins.has(i) ? 0 : cfg.mass / n,
          shape: new C.Particle(),
          position: new C.Vec3(v.x, v.y, v.z),
          material: mat,
          linearDamping: 0.12,
          collisionFilterGroup: 2,
          collisionFilterMask: 1,
        });
        if (b.mass) b.velocity.set(...cfg.velocity);
        world.addBody(b);
        return b;
      });
      const links = new Set<string>();
      function connect(i: number, j: number) {
        const k = [Math.min(i, j), Math.max(i, j)].join(":");
        if (i === j || links.has(k)) return;
        links.add(k);
        world.addConstraint(new C.DistanceConstraint(particles[i], particles[j]));
      }
      for (const [a, b] of edgeList(mesh)) connect(a, b);
      for (const face of mesh.faces) for (let i = 2; i < face.length - 1; i++) connect(face[0], face[i]);
      if (cfg.type === "soft") {
        // Interior springs to the opposite side provide resistance to volume collapse.
        const center = new T.Vector3().fromArray(mesh.pos);
        const bounds = new T.Box3().setFromArray(mesh.pos);
        bounds.getCenter(center);
        const p = new T.Vector3(),
          other = new T.Vector3();
        for (let i = 0; i < n; i++) {
          p.fromArray(mesh.pos, 3 * i)
            .negate()
            .addScaledVector(center, 2);
          let best = Infinity,
            index = 0;
          for (let j = 0; j < n; j++) {
            const d = other.fromArray(mesh.pos, 3 * j).distanceToSquared(p);
            if (d < best) {
              index = j;
              best = d;
            }
          }
          connect(i, index);
        }
      }
      const inv = matrix.clone().invert();
      result.frames = [];
      record.push(() => {
        result.frames!.push(
          particles.flatMap((b) => new T.Vector3(b.position.x, b.position.y, b.position.z).applyMatrix4(inv).toArray()),
        );
      });
      continue;
    }
    const bounds = new T.Box3().setFromArray(mesh.pos);
    const offset = bounds.getCenter(new T.Vector3()).multiply(new T.Vector3(...o.scale));
    const half = bounds
      .getSize(new T.Vector3())
      .multiply(new T.Vector3(...o.scale))
      .multiplyScalar(0.5)
      .toArray()
      .map((v) => Math.max(0.005, Math.abs(v)));
    const center = offset.clone().applyQuaternion(q).add(pos);
    const body = new C.Body({
      mass: cfg.type === "static" ? 0 : cfg.mass,
      material: mat,
      shape: cfg.type === "sphere" ? new C.Sphere(Math.max(...half)) : new C.Box(new C.Vec3(...half)),
      position: new C.Vec3(center.x, center.y, center.z),
    });
    body.quaternion.set(q.x, q.y, q.z, q.w);
    if (body.mass) body.velocity.set(...cfg.velocity);
    bodies.set(o.id, body);
    world.addBody(body);
    if (body.mass)
      record.push(() => {
        const r = new T.Quaternion(...body.quaternion.toArray());
        const t = new T.Vector3(...body.position.toArray()).sub(offset.clone().applyQuaternion(r));
        const e = new T.Euler().setFromQuaternion(r);
        result.keys.push({
          frame: frameStart + result.keys.length,
          position: t.toArray(),
          rotation: [e.x, e.y, e.z],
          ease: "linear",
        });
      });
  }
  for (const obj of actors)
    if (obj.body!.tether) {
      const a = bodies.get(obj.id),
        b = bodies.get(obj.body!.tether);
      if (!a || !b || a === b) throw Error("Choose two different rigid bodies for a tether.");
      world.addConstraint(new C.DistanceConstraint(a, b));
    }
  const sub = Math.ceil(90 / fps);
  for (let i = 0; i < count; i++) {
    if (i)
      for (let j = 0; j < sub; j++) {
        for (const b of world.bodies) if (b.mass) b.force.set(wind[0] * b.mass, wind[1] * b.mass, wind[2] * b.mass);
        world.step(1 / (fps * sub));
      }
    for (const write of record) write();
  }
  if (
    output.some(
      (o) =>
        o.frames?.some((f) => !f.every(Number.isFinite)) ||
        o.keys.some((k) => ![...k.position!, ...k.rotation!].every(Number.isFinite)),
    )
  )
    throw Error("Simulation unstable. Reduce the forces.");
  return output;
}
