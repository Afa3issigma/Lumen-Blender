import { CubicBezierCurve3, CurvePath, ShapeUtils, Vector2, Vector3 as V } from "three";
import { flipFaces, type PolyMesh } from "./mesh";
import type { Vec3 } from "./types";

type Knot = Vec3 | { point: Vec3; in?: Vec3; out?: Vec3 };
type Curve = { type?: "bezier"; points: Knot[]; closed?: boolean; resolution?: number };
type Options = {
  name?: string;
  position?: Vec3;
  resolution?: number;
  capped?: boolean;
  smooth?: boolean;
  generateUVs?: boolean;
  twist?: number;
};
function point(p: Vec3) {
  if (!Array.isArray(p) || p.length !== 3 || !p.every(Number.isFinite))
    throw Error("Use finite XYZ points and handles.");
  return new V(...p);
}
function resolution(n: number) {
  if (!Number.isInteger(n) || n < 3 || n > 256) throw Error("Resolution must be an integer from 3 to 256.");
  return n;
}
function sample(c: Curve, n = resolution(c?.resolution ?? 32)) {
  if (
    !Array.isArray(c?.points) ||
    c.points.length > 256 ||
    (c.type !== undefined && c.type !== "bezier") ||
    (c.closed !== undefined && typeof c.closed !== "boolean")
  )
    throw Error("Expected a Bézier curve with at most 256 knots.");
  const path = new CurvePath<V>();
  if (!c.closed && c.points.length === 4 && c.points.every(Array.isArray)) {
    const [a, b, d, e] = (c.points as Vec3[]).map(point);
    path.add(new CubicBezierCurve3(a, b, d, e));
  } else {
    const knots = c.points.map((k) => (Array.isArray(k) ? { point: k } : k));
    if (knots.length < (c.closed ? 3 : 2))
      throw Error("Use at least three knots for a closed profile or two for an open curve.");
    for (let i = 0; i < knots.length - (c.closed ? 0 : 1); i++) {
      const a = knots[i],
        b = knots[(i + 1) % knots.length];
      const p = point(a?.point),
        q = point(b?.point);
      if (p.equals(q)) throw Error("Remove repeated knots. Closed curves close automatically.");
      path.add(new CubicBezierCurve3(p, a.out ? point(a.out) : p, b.in ? point(b.in) : q, q));
    }
  }
  if (!(path.getLength() > 1e-9)) throw Error("Curve has no length.");
  return Array.from({ length: c.closed ? n : n + 1 }, (_, i) => path.getPoint(i / n));
}

function align(prev: V[], row: V[], closed: boolean) {
  let best = Infinity,
    result = row;
  for (const loop of [row, [...row].reverse()]) {
    for (let j = 0; j < (closed ? row.length : 1); j++) {
      let cost = 0;
      for (let i = 0; i < row.length; i++) cost += prev[i].distanceToSquared(loop[(i + j) % row.length]);
      if (cost < best) {
        best = cost;
        result = loop.slice(j).concat(loop.slice(0, j));
      }
    }
  }
  return result;
}

function transport(profile: V[], path: V[], twist: number) {
  if (!Number.isFinite(twist) || profile.some((p) => Math.abs(p.z) > 1e-8))
    throw Error("Sweep needs an XY profile at Z=0 and finite twist in radians.");
  let prior: V | undefined;
  const x = new V();
  return path.map((p, i) => {
    const tangent = path[Math.min(i + 1, path.length - 1)]
      .clone()
      .sub(path[Math.max(0, i - 1)])
      .normalize();
    if (!tangent.lengthSq() || (prior && prior.dot(tangent) < -0.9999))
      throw Error("Path reverses direction. Adjust handles or increase resolution.");
    if (!prior)
      x.set(0, Math.abs(tangent.y) < 0.95 ? 1 : 0, Math.abs(tangent.y) < 0.95 ? 0 : 1)
        .cross(tangent)
        .normalize();
    else {
      const axis = prior.clone().cross(tangent);
      if (axis.lengthSq() > 1e-20) x.applyAxisAngle(axis.normalize(), prior.angleTo(tangent));
      x.addScaledVector(tangent, -x.dot(tangent)).normalize();
    }
    prior = tangent;
    const u = x.clone().applyAxisAngle(tangent, (twist * i) / (path.length - 1)),
      v = tangent.clone().cross(u);
    return profile.map((q) => p.clone().addScaledVector(u, q.x).addScaledVector(v, q.y));
  });
}

function surface(rows: V[][], closed: boolean, opts: Options) {
  if (opts.capped && !closed) throw Error("Caps require closed profiles.");
  const n = rows[0].length,
    segments = closed ? n : n - 1;
  const vertices = rows.flat();
  const mesh: PolyMesh = { pos: vertices.flatMap((p) => p.toArray()), faces: [], uvs: [] };
  function face(f: number[], uv: number[][]) {
    mesh.faces.push(f);
    if (mesh.uvs) mesh.uvs.push(uv);
  }
  for (let j = 0; j < rows.length - 1; j++)
    for (let i = 0; i < segments; i++) {
      const a = j * n + i,
        b = j * n + ((i + 1) % n);
      const u = i / segments,
        U = (i + 1) / segments,
        v = j / (rows.length - 1),
        W = (j + 1) / (rows.length - 1);
      face(
        [a, b, b + n, a + n],
        [
          [u, v],
          [U, v],
          [U, W],
          [u, W],
        ],
      );
    }
  if (opts.capped)
    for (const j of [0, rows.length - 1]) {
      const row = rows[j],
        normal = new V();
      row.forEach((p, i) => normal.add(p.clone().cross(row[(i + 1) % n])));
      if (!normal.lengthSq()) throw Error("Cannot cap a collapsed profile.");
      normal.normalize();
      const x = row[1].clone().sub(row[0]).normalize(),
        y = normal.clone().cross(x);
      const flat = row.map((p) => {
        const d = p.clone().sub(row[0]);
        if (Math.abs(normal.dot(d)) > 1e-6 * Math.max(1, d.length())) throw Error("Cap profiles must be planar.");
        return new Vector2(d.dot(x), d.dot(y));
      });
      // A centre fan keeps collinear samples on straight edges connected to the sides.
      const scale = Math.max(...flat.map((p) => p.length()));
      const middle = flat.reduce((a, p) => a.add(p), new Vector2()).divideScalar(n);
      const fan = flat.every(
        (p, i) =>
          p
            .clone()
            .sub(middle)
            .cross(flat[(i + 1) % n].clone().sub(middle)) >
          1e-12 * scale * scale,
      );
      const triangles = fan ? flat.map((_, i) => [i, (i + 1) % n, n]) : ShapeUtils.triangulateShape(flat, []);
      if (fan) {
        const center = row.reduce((a, p) => a.add(p), new V()).divideScalar(n);
        flat.push(middle);
        vertices.push(center);
        mesh.pos.push(...center.toArray());
      }
      if (!fan && triangles.length !== n - 2) throw Error("Use a simple closed profile without crossing edges.");
      for (const tri of triangles) {
        if (!j) tri.reverse();
        face(
          tri.map((i) => (i === n ? vertices.length - 1 : j * n + i)),
          tri.map((i) => [0.5 + (0.5 * flat[i].x) / scale, 0.5 + (0.5 * flat[i].y) / scale]),
        );
      }
    }
  let volume = 0;
  for (const f of mesh.faces)
    for (let k = 1; k < f.length - 1; k++) {
      const a = vertices[f[0]],
        b = vertices[f[k]],
        c = vertices[f[k + 1]];
      const area = b.clone().sub(a).cross(c.clone().sub(a));
      if (!(area.lengthSq() > 1e-24) || !Number.isFinite(area.lengthSq()))
        throw Error("Degenerate surface. Separate the sections or adjust the curve.");
      volume += area.dot(a.clone().sub(vertices[0]));
    }
  if (opts.generateUVs === false) delete mesh.uvs;
  if (opts.capped && Math.abs(volume) < 1e-15) throw Error("Capped surface has no volume.");
  return opts.capped && volume < 0 ? flipFaces(mesh, null) : mesh;
}

export function buildSurface(op: "loft" | "sweep", a: Curve[] | Curve, b: Curve | Options, c?: Options) {
  const opts = (op === "loft" ? b : c) as Options | undefined;
  const options = opts ?? {};
  if (
    typeof options !== "object" ||
    Array.isArray(options) ||
    [options.capped, options.smooth, options.generateUVs].some((v) => v !== undefined && typeof v !== "boolean")
  )
    throw Error("Check surface options.");
  const profiles = Array.isArray(a) ? a : [a];
  if (op === "loft" && (profiles.length < 2 || profiles.length > 128)) throw Error("Loft needs 2–128 profiles.");
  const closed = !!profiles[0]?.closed;
  if (profiles.some((p) => !!p?.closed !== closed)) throw Error("Use either all open or all closed profiles.");
  const n = resolution(options.resolution ?? Math.max(...profiles.map((p) => resolution(p?.resolution ?? 32))));
  const rows: V[][] = [];
  if (op === "sweep") {
    if (Array.isArray(a) || (b as Curve)?.closed) throw Error("Use one profile and an open path.");
    rows.push(...transport(sample(a, n), sample(b as Curve), options.twist ?? 0));
  } else
    for (const profile of profiles) {
      const row = sample(profile, n);
      rows.push(rows.length ? align(rows[rows.length - 1], row, closed) : row);
    }
  return { mesh: surface(rows, closed, options), options };
}
