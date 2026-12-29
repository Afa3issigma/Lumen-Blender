import type { PolyMesh, Vec3 } from "./mesh";
import { bevelAll } from "./mesh";
import type { PrimitiveSpec } from "./types";

function push(pos: number[], x: number, y: number, z: number) {
  pos.push(x, y, z);
}

export function createCube(w = 2, h = 2, d = 2): PolyMesh {
  const x = w / 2, y = h / 2, z = d / 2;
  return {
    pos: [-x, -y, -z, x, -y, -z, x, y, -z, -x, y, -z, -x, -y, z, x, -y, z, x, y, z, -x, y, z],
    faces: [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [3, 7, 6, 2],
      [0, 1, 5, 4],
      [1, 2, 6, 5],
      [0, 4, 7, 3],
    ],
  };
}

export function createPlane(w = 4, d = 4, seg = 10): PolyMesh {
  const sx = Math.max(1, Math.min(64, seg | 0));
  const sz = sx;
  const pos: number[] = [];
  const faces: number[][] = [];
  for (let iz = 0; iz <= sz; iz++) {
    for (let ix = 0; ix <= sx; ix++) {
      push(pos, -w / 2 + (ix / sx) * w, 0, -d / 2 + (iz / sz) * d);
    }
  }
  const row = sx + 1;
  for (let iz = 0; iz < sz; iz++) {
    for (let ix = 0; ix < sx; ix++) {
      const a = iz * row + ix;
      faces.push([a, a + 1, a + 1 + row, a + row]);
    }
  }
  return { pos, faces };
}

export function createSphere(radius = 1, seg = 24, rings = 16): PolyMesh {
  const s = Math.max(3, Math.min(64, seg | 0));
  const r = Math.max(2, Math.min(48, rings | 0));
  const pos: number[] = [];
  const faces: number[][] = [];
  for (let y = 0; y <= r; y++) {
    const v = y / r;
    const phi = v * Math.PI;
    for (let x = 0; x <= s; x++) {
      const u = x / s;
      const theta = u * Math.PI * 2;
      push(pos, radius * Math.sin(phi) * Math.cos(theta), radius * Math.cos(phi), radius * Math.sin(phi) * Math.sin(theta));
    }
  }
  const row = s + 1;
  for (let y = 0; y < r; y++) {
    for (let x = 0; x < s; x++) {
      const a = y * row + x;
      const b = a + 1;
      const c = a + row + 1;
      const d = a + row;
      if (y === 0) faces.push([a, c, d]);
      else if (y === r - 1) faces.push([a, b, c]);
      else faces.push([a, b, c, d]);
    }
  }
  return { pos, faces };
}

export function createCylinder(radius = 1, height = 2, seg = 24): PolyMesh {
  const s = Math.max(3, Math.min(64, seg | 0));
  const pos: number[] = [];
  const y = height / 2;
  for (let i = 0; i < s; i++) {
    const t = (i / s) * Math.PI * 2;
    push(pos, Math.cos(t) * radius, -y, Math.sin(t) * radius);
  }
  for (let i = 0; i < s; i++) {
    const t = (i / s) * Math.PI * 2;
    push(pos, Math.cos(t) * radius, y, Math.sin(t) * radius);
  }
  const bottom = pos.length / 3;
  push(pos, 0, -y, 0);
  const top = pos.length / 3;
  push(pos, 0, y, 0);
  const faces: number[][] = [];
  for (let i = 0; i < s; i++) {
    const n = (i + 1) % s;
    faces.push([i, n, n + s, i + s]);
    faces.push([bottom, n, i]);
    faces.push([top, i + s, n + s]);
  }
  return { pos, faces };
}

export function createCone(radius = 1, height = 2, seg = 24): PolyMesh {
  const s = Math.max(3, Math.min(64, seg | 0));
  const pos: number[] = [];
  const y = height / 2;
  for (let i = 0; i < s; i++) {
    const t = (i / s) * Math.PI * 2;
    push(pos, Math.cos(t) * radius, -y, Math.sin(t) * radius);
  }
  const apex = pos.length / 3;
  push(pos, 0, y, 0);
  const bottom = pos.length / 3;
  push(pos, 0, -y, 0);
  const faces: number[][] = [];
  for (let i = 0; i < s; i++) {
    const n = (i + 1) % s;
    faces.push([i, n, apex]);
    faces.push([bottom, n, i]);
  }
  return { pos, faces };
}

export function createTorus(radius = 1, tube = 0.35, seg = 24, rings = 16): PolyMesh {
  const s = Math.max(3, Math.min(64, seg | 0));
  const r = Math.max(3, Math.min(48, rings | 0));
  const pos: number[] = [];
  const faces: number[][] = [];
  for (let i = 0; i < r; i++) {
    const u = (i / r) * Math.PI * 2;
    const cu = Math.cos(u), su = Math.sin(u);
    for (let j = 0; j < s; j++) {
      const v = (j / s) * Math.PI * 2;
      const cv = Math.cos(v), sv = Math.sin(v);
      push(pos, (radius + tube * cv) * cu, tube * sv, (radius + tube * cv) * su);
    }
  }
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < s; j++) {
      const a = i * s + j;
      const b = i * s + ((j + 1) % s);
      const c = ((i + 1) % r) * s + ((j + 1) % s);
      const d = ((i + 1) % r) * s + j;
      faces.push([a, b, c, d]);
    }
  }
  return { pos, faces };
}

export function createCapsule(radius = 0.6, height = 2, seg = 16, rings = 8): PolyMesh {
  const s = Math.max(6, Math.min(40, seg | 0));
  const r = Math.max(2, Math.min(16, rings | 0));
  const cyl = Math.max(0, height / 2 - radius);
  const pos: number[] = [];
  const faces: number[][] = [];
  const rows: number[] = [];
  for (let y = 0; y <= r; y++) {
    const phi = (y / r) * (Math.PI / 2);
    const ring: number[] = [];
    for (let x = 0; x < s; x++) {
      const theta = (x / s) * Math.PI * 2;
      ring.push(pos.length / 3);
      push(pos, Math.cos(theta) * Math.sin(phi) * radius, -cyl - Math.cos(phi) * radius, Math.sin(theta) * Math.sin(phi) * radius);
    }
    rows.push(ring[0]);
  }
  const midStart = rows.length;
  for (let y = 0; y <= 1; y++) {
    const ringY = y === 0 ? -cyl : cyl;
    for (let x = 0; x < s; x++) {
      const theta = (x / s) * Math.PI * 2;
      push(pos, Math.cos(theta) * radius, ringY, Math.sin(theta) * radius);
    }
    rows.push(pos.length / 3 - s);
  }
  for (let y = 0; y <= r; y++) {
    const phi = (y / r) * (Math.PI / 2);
    for (let x = 0; x < s; x++) {
      const theta = (x / s) * Math.PI * 2;
      push(pos, Math.cos(theta) * Math.cos(phi) * radius, cyl + Math.sin(phi) * radius, Math.sin(theta) * Math.cos(phi) * radius);
    }
    rows.push(pos.length / 3 - s);
  }
  const totalRows = rows.length;
  for (let y = 0; y < totalRows - 1; y++) {
    for (let x = 0; x < s; x++) {
      const a = rows[y] + x;
      const b = rows[y] + ((x + 1) % s);
      const c = rows[y + 1] + ((x + 1) % s);
      const d = rows[y + 1] + x;
      if (y === 0) faces.push([b, c, d]);
      else if (y === totalRows - 2) faces.push([a, b, c]);
      else faces.push([a, b, c, d]);
    }
  }
  void midStart;
  return { pos, faces };
}

export function createRounded(w = 2, h = 2, d = 2, amount = 0.2): PolyMesh {
  return bevelAll(createCube(w, h, d), amount);
}

export function meshFromSpec(spec: PrimitiveSpec): PolyMesh {
  switch (spec.type) {
    case "sphere":
      return createSphere(spec.radius, spec.segments, spec.rings);
    case "cylinder":
      return createCylinder(spec.radius, spec.height, spec.segments);
    case "cone":
      return createCone(spec.radius, spec.height, spec.segments);
    case "plane":
      return createPlane(spec.width, spec.depth, spec.segments);
    case "torus":
      return createTorus(spec.radius, spec.tube, spec.segments, spec.rings);
    case "capsule":
      return createCapsule(spec.radius, spec.height, spec.segments, spec.rings);
    case "rounded":
      return createRounded(spec.width, spec.height, spec.depth, spec.tube || 0.2);
    default:
      return createCube(spec.width, spec.height, spec.depth);
  }
}

export function defaultSpec(type: PrimitiveSpec["type"]): PrimitiveSpec {
  return {
    type,
    width: type === "plane" ? 4 : 2,
    height: 2,
    depth: type === "plane" ? 4 : 2,
    radius: 1,
    tube: type === "rounded" ? 0.2 : 0.35,
    segments: type === "plane" ? 10 : 24,
    rings: 16,
  };
}

export const PRIMITIVE_BLURB: Record<PrimitiveSpec["type"], string> = {
  cube: "A box. Best first shape for extruding walls and furniture.",
  sphere: "A round ball. Good for heads, planets, and beads.",
  cylinder: "A tube with flat caps. Good for cans, columns, and pipes.",
  cone: "A pointed shape. Good for roofs, trees, and spikes.",
  plane: "A flat grid. Subdivided so sculpting and displacement work.",
  torus: "A doughnut. Good for rings and tires.",
  capsule: "A pill with rounded ends. Good for simple characters.",
  rounded: "A box with softened edges.",
};

export function offsetVec(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
