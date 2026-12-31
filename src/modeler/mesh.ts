export type PolyMesh = {
  creaseAngle?: number;
  pos: number[];
  faces: number[][];
  uvs?: number[][][];
  seams?:string[];
  normalWeight?:number;
  mask?:number[];
};

export type Vec3 = [number, number, number];

const EPS = 1e-8;

export function vertCount(mesh: PolyMesh): number {
  return (mesh.pos.length / 3) | 0;
}

export function cloneMesh(mesh: PolyMesh): PolyMesh {
  return {
    pos: mesh.pos.slice(),
    faces: mesh.faces.map((f) => f.slice()),
    creaseAngle:mesh.creaseAngle,normalWeight:mesh.normalWeight,
    seams:mesh.seams?.slice(),mask:mesh.mask?.slice(),
    uvs: mesh.uvs?.map((f) => f.map((uv) => uv.slice() as [number, number])),
  };
}

function v3(mesh: PolyMesh, i: number): Vec3 {
  return [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]];
}

function setV(pos: number[], i: number, p: Vec3) {
  pos[i * 3] = p[0];
  pos[i * 3 + 1] = p[1];
  pos[i * 3 + 2] = p[2];
}

function addV(pos: number[], p: Vec3): number {
  const i = (pos.length / 3) | 0;
  pos.push(p[0], p[1], p[2]);
  return i;
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}
export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}
export function mul(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}
export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
export function len(a: Vec3): number {
  return Math.hypot(a[0], a[1], a[2]);
}
export function norm(a: Vec3): Vec3 {
  const l = len(a);
  if (l < EPS) return [0, 1, 0];
  return [a[0] / l, a[1] / l, a[2] / l];
}
export function lerp(a: Vec3, b: Vec3, t: number): Vec3 {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

export function edgeKey(a: number, b: number): string {
  return a < b ? `${a}:${b}` : `${b}:${a}`;
}

export function validateMesh(mesh: PolyMesh): string | null {
  if (!mesh || !Array.isArray(mesh.pos) || !Array.isArray(mesh.faces)) return "This shape has no mesh data.";
  if (mesh.pos.length % 3 !== 0) return "Vertex positions are incomplete.";
  if (mesh.pos.length / 3 > 400_000) return "This mesh is too large for the browser (over 400,000 vertices).";
  const n = vertCount(mesh);
  for (let i = 0; i < mesh.pos.length; i++) {
    if (!Number.isFinite(mesh.pos[i])) return "This mesh contains invalid numbers and was stopped before it could crash the view.";
  }
  for (const f of mesh.faces) {
    if (!Array.isArray(f) || f.length < 3) return "A face has fewer than 3 vertices.";
    for (const idx of f) {
      if (!Number.isInteger(idx) || idx < 0 || idx >= n) return "A face points at a missing vertex.";
    }
  }
  return null;
}

export function faceNormal(mesh: PolyMesh, face: number[]): Vec3 {
  let nx = 0, ny = 0, nz = 0;
  for (let i = 0; i < face.length; i++) {
    const a = v3(mesh, face[i]);
    const b = v3(mesh, face[(i + 1) % face.length]);
    nx += (a[1] - b[1]) * (a[2] + b[2]);
    ny += (a[2] - b[2]) * (a[0] + b[0]);
    nz += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return norm([nx, ny, nz]);
}

export function faceCentroid(mesh: PolyMesh, face: number[]): Vec3 {
  let x = 0, y = 0, z = 0;
  for (const i of face) {
    x += mesh.pos[i * 3];
    y += mesh.pos[i * 3 + 1];
    z += mesh.pos[i * 3 + 2];
  }
  const n = face.length || 1;
  return [x / n, y / n, z / n];
}

export function meshCentroid(mesh: PolyMesh): Vec3 {
  const n = vertCount(mesh) || 1;
  let x = 0, y = 0, z = 0;
  for (let i = 0; i < mesh.pos.length; i += 3) {
    x += mesh.pos[i];
    y += mesh.pos[i + 1];
    z += mesh.pos[i + 2];
  }
  return [x / n, y / n, z / n];
}

export function signedVolume(mesh: PolyMesh): number {
  let v = 0;
  for (const f of mesh.faces) {
    if (f.length < 3) continue;
    const a = v3(mesh, f[0]);
    for (let k = 1; k < f.length - 1; k++) {
      const b = v3(mesh, f[k]);
      const c = v3(mesh, f[k + 1]);
      v += dot(a, cross(b, c));
    }
  }
  return v / 6;
}

function matchOrientation(source: PolyMesh, result: PolyMesh): PolyMesh {
  const sv = signedVolume(source);
  const rv = signedVolume(result);
  if (Math.abs(sv) < 1e-6 || Math.abs(rv) < 1e-6) return result;
  if (sv * rv < 0) {
    result.faces = result.faces.map((f) => f.slice().reverse());
  }
  return result;
}

export function vertexNormals(mesh: PolyMesh): Float32Array {
  const n = vertCount(mesh);
  const acc = new Float32Array(n * 3);
  for (const f of mesh.faces) {
    const fn = faceNormal(mesh, f);
    const c = faceCentroid(mesh, f);
    let area = 0;
    for (let k = 1; k < f.length - 1; k++) {
      area += len(cross(sub(v3(mesh, f[k]), v3(mesh, f[0])), sub(v3(mesh, f[k + 1]), v3(mesh, f[0])))) * 0.5;
    }
    const w = Math.pow(Math.max(area, EPS),mesh.normalWeight??1);
    for (const i of f) {
      acc[i * 3] += fn[0] * w;
      acc[i * 3 + 1] += fn[1] * w;
      acc[i * 3 + 2] += fn[2] * w;
    }
    void c;
  }
  for (let i = 0; i < n; i++) {
    const l = Math.hypot(acc[i * 3], acc[i * 3 + 1], acc[i * 3 + 2]);
    if (l < EPS) {
      acc[i * 3 + 1] = 1;
    } else {
      acc[i * 3] /= l;
      acc[i * 3 + 1] /= l;
      acc[i * 3 + 2] /= l;
    }
  }
  return acc;
}

export function vertexAO(mesh: PolyMesh): Float32Array {
  const vn = vertexNormals(mesh);
  const n = vertCount(mesh);
  const acc = new Float32Array(n);
  const count = new Uint16Array(n);
  for (const f of mesh.faces) {
    const fn = faceNormal(mesh, f);
    for (const i of f) {
      const d = fn[0] * vn[i * 3] + fn[1] * vn[i * 3 + 1] + fn[2] * vn[i * 3 + 2];
      acc[i] += d;
      count[i]++;
    }
  }
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const crease = count[i] ? acc[i] / count[i] : 1;
    out[i] = Math.min(1, Math.max(0.25, crease));
  }
  return out;
}

function basis(n: Vec3): [Vec3, Vec3] {
  const a = Math.abs(n[1]) < 0.9 ? ([0, 1, 0] as Vec3) : ([1, 0, 0] as Vec3);
  const t = norm(cross(a, n));
  const b = norm(cross(n, t));
  return [t, b];
}

function insetPolygon3D(pts: Vec3[], dist: number): Vec3[] {
  if (pts.length < 3 || dist <= EPS) return pts.map((p) => p.slice() as Vec3);
  const nrm = norm(faceNormal({ pos: pts.flat(), faces: [pts.map((_, i) => i)] }, pts.map((_, i) => i)));
  const [t, b] = basis(nrm);
  const p2 = pts.map((p) => [dot(p, t), dot(p, b)] as [number, number]);
  let minEdge = Infinity;
  for (let i = 0; i < p2.length; i++) {
    const q = p2[(i + 1) % p2.length];
    minEdge = Math.min(minEdge, Math.hypot(q[0] - p2[i][0], q[1] - p2[i][1]));
  }
  const d = Math.min(Math.abs(dist), minEdge * 0.45);
  const sign = dist < 0 ? -1 : 1;
  let area = 0;
  for (let i = 0; i < p2.length; i++) {
    const q = p2[(i + 1) % p2.length];
    area += p2[i][0] * q[1] - q[0] * p2[i][1];
  }
  const ccw = area > 0;
  const out2: [number, number][] = [];
  const nn = p2.length;
  for (let i = 0; i < nn; i++) {
    const prev = p2[(i - 1 + nn) % nn];
    const curr = p2[i];
    const next = p2[(i + 1) % nn];
    let e1x = curr[0] - prev[0], e1y = curr[1] - prev[1];
    let e2x = next[0] - curr[0], e2y = next[1] - curr[1];
    const l1 = Math.hypot(e1x, e1y) || 1;
    const l2 = Math.hypot(e2x, e2y) || 1;
    e1x /= l1; e1y /= l1; e2x /= l2; e2y /= l2;
    let n1x = -e1y, n1y = e1x, n2x = -e2y, n2y = e2x;
    if (!ccw) {
      n1x *= -1; n1y *= -1; n2x *= -1; n2y *= -1;
    }
    n1x *= sign; n1y *= sign; n2x *= sign; n2y *= sign;
    const p1: [number, number] = [curr[0] + n1x * d, curr[1] + n1y * d];
    const p2p: [number, number] = [curr[0] + n2x * d, curr[1] + n2y * d];
    const den = e1x * e2y - e1y * e2x;
    let hit: [number, number];
    if (Math.abs(den) < 1e-6) {
      hit = [(p1[0] + p2p[0]) * 0.5, (p1[1] + p2p[1]) * 0.5];
    } else {
      const dx = p2p[0] - p1[0];
      const dy = p2p[1] - p1[1];
      const tt = (dx * e2y - dy * e2x) / den;
      hit = [p1[0] + e1x * tt, p1[1] + e1y * tt];
    }
    out2.push(hit);
  }
  const planeD = dot(pts[0], nrm);
  return out2.map(([u, v]) => add(add(mul(t, u), mul(b, v)), mul(nrm, planeD)) as Vec3);
}

function orientFace(mesh: PolyMesh, face: number[], prefer: Vec3): number[] {
  const n = faceNormal(mesh, face);
  if (dot(n, prefer) < 0) return face.slice().reverse();
  return face;
}

export function extrudeFaces(mesh: PolyMesh, faceIndices: number[], distance: number): PolyMesh {
  if (faceIndices.length === 0) return cloneMesh(mesh);
  const src = cloneMesh(mesh);
  const selected = new Set(faceIndices.filter((i) => i >= 0 && i < src.faces.length));
  if (selected.size === 0) return src;
  const edgeUse = new Map<string, { a: number; b: number; count: number; dir: [number, number] }>();
  for (const fi of selected) {
    const f = src.faces[fi];
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const key = edgeKey(a, b);
      const rec = edgeUse.get(key) ?? { a, b, count: 0, dir: [a, b] as [number, number] };
      rec.count++;
      rec.dir = [a, b];
      edgeUse.set(key, rec);
    }
  }
  const used = new Set<number>();
  for (const fi of selected) for (const vi of src.faces[fi]) used.add(vi);
  const map = new Map<number, number>();
  const pos = src.pos.slice();
  for (const vi of used) {
    map.set(vi, addV(pos, v3(src, vi)));
  }
  const next: PolyMesh = { pos, faces: src.faces.map((f) => f.slice()) };
  const vertN = new Map<number, Vec3>();
  for (const vi of used) {
    let n: Vec3 = [0, 0, 0];
    for (const fi of selected) {
      if (src.faces[fi].includes(vi)) n = add(n, faceNormal(src, src.faces[fi]));
    }
    vertN.set(vi, norm(n));
  }
  for (const [vi, ni] of map) {
    const p = add(v3(src, vi), mul(vertN.get(vi) ?? [0, 1, 0], distance));
    setV(pos, ni, p);
  }
  for (const fi of selected) {
    next.faces[fi] = src.faces[fi].map((vi) => map.get(vi)!);
  }
  for (const rec of edgeUse.values()) {
    if (rec.count !== 1) continue;
    const [a, b] = rec.dir;
    const na = map.get(a)!;
    const nb = map.get(b)!;
    const quad = [a, b, nb, na];
    const mid = faceCentroid(next, quad);
    const oldMid = faceCentroid(src, [a, b]);
    const prefer = norm(sub(mid, oldMid).map((x, i) => (Math.abs(x) < EPS ? (i === 1 ? 1 : 0) : x)) as unknown as Vec3);
    const outward = add(oldMid, mul(faceNormal(src, src.faces[[...selected][0]]), 0.001));
    void outward;
    next.faces.push(orientFace(next, quad, prefer[0] || prefer[1] || prefer[2] ? sub(mid, meshCentroid(src)) : [0, 1, 0]));
  }
  next.uvs = undefined;
  return next;
}

export function insetFaces(mesh: PolyMesh, faceIndices: number[], distance: number): PolyMesh {
  if (faceIndices.length === 0 || Math.abs(distance) < EPS) return cloneMesh(mesh);
  const selected = new Set(faceIndices);
  const pos = mesh.pos.slice();
  const faces: number[][] = [];
  for (let fi = 0; fi < mesh.faces.length; fi++) {
    const f = mesh.faces[fi];
    if (!selected.has(fi) || f.length < 3) {
      faces.push(f.slice());
      continue;
    }
    const pts = f.map((i) => v3({ pos, faces: [] }, i));
    const inset = insetPolygon3D(pts, distance);
    const ids = inset.map((p) => addV(pos, p));
    for (let i = 0; i < f.length; i++) {
      const j = (i + 1) % f.length;
      const quad = [f[i], f[j], ids[j], ids[i]];
      const prefer = faceNormal(mesh, f);
      faces.push(orientFace({ pos, faces: [] }, quad, prefer));
    }
    const innerPrefer = faceNormal(mesh, f);
    faces.push(orientFace({ pos, faces: [] }, ids, innerPrefer));
  }
  return { pos, faces };
}

type EdgeRef = { fi: number; corner: number; a: number; b: number };

export function bevelAll(mesh: PolyMesh, distance: number,segments=1,profile=0.5): PolyMesh {
  if (distance <= EPS) return cloneMesh(mesh);
  const faces = mesh.faces;
  const rims=new Map<number,number[]>();
  const insetIds: number[][] = [];
  const pos = [] as number[];
  const scratch: PolyMesh = { pos: mesh.pos.slice(), faces };
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    const pts = f.map((i) => v3(scratch, i));
    const inset = insetPolygon3D(pts, distance);
    insetIds[fi] = inset.map((p) => addV(pos, p));
  }
  const built: PolyMesh = { pos, faces: [] };
  for (let fi = 0; fi < faces.length; fi++) {
    if (insetIds[fi].length >= 3) {
      built.faces.push(orientFace(built, insetIds[fi].slice(), faceNormal(mesh, faces[fi])));
    }
  }
  const edgeMap = new Map<string, EdgeRef[]>();
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let c = 0; c < f.length; c++) {
      const a = f[c];
      const b = f[(c + 1) % f.length];
      const key = edgeKey(a, b);
      const arr = edgeMap.get(key) ?? [];
      arr.push({ fi, corner: c, a, b });
      edgeMap.set(key, arr);
    }
  }
  for (const refs of edgeMap.values()) {
    if (refs.length < 2) continue;
    const r0 = refs[0];
    const r1 = refs[1];
    const i0a = insetIds[r0.fi][r0.corner];
    const i0b = insetIds[r0.fi][(r0.corner + 1) % insetIds[r0.fi].length];
    const i1a = insetIds[r1.fi][r1.corner];
    const i1b = insetIds[r1.fi][(r1.corner + 1) % insetIds[r1.fi].length];
    let bSide = i1a;
    let aSide = i1b;
    if (r1.a === r0.b && r1.b === r0.a) {
      bSide = i1a;
      aSide = i1b;
    } else if (r1.a === r0.a && r1.b === r0.b) {
      aSide = i1a;
      bSide = i1b;
    }
    let left=i0a,right=i0b;
    const steps=Math.min(8,Math.max(1,Math.round(segments)));
    const arc=(a:number,b:number,v:number,t:number)=>{
      if(t===1)return b;
      const q=lerp(v3(built,a),v3(built,b),t);
      const id=addV(pos,lerp(q,v3(mesh,v),4*t*(1-t)*profile*0.85));
      const ids=rims.get(v)??[];ids.push(id);rims.set(v,ids);
      return id;
    };
    const prefer=add(faceNormal(mesh,faces[r0.fi]),faceNormal(mesh,faces[r1.fi]));
    for(let j=1;j<=steps;j++){
      const l=arc(i0a,aSide,r0.a,j/steps),r=arc(i0b,bSide,r0.b,j/steps);
      built.faces.push(orientFace(built,[left,right,r,l],prefer));
      left=l;right=r;
    }
  }
  const vertFaces = new Map<number, { fi: number; corner: number }[]>();
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let c = 0; c < f.length; c++) {
      const arr = vertFaces.get(f[c]) ?? [];
      arr.push({ fi, corner: c });
      vertFaces.set(f[c], arr);
    }
  }
  for (const [vi, refs] of vertFaces) {
    if (refs.length < 3) continue;
    const origin = v3(mesh, vi);
    const n = norm(refs.reduce<Vec3>((acc, r) => add(acc, faceNormal(mesh, faces[r.fi])), [0, 0, 0]));
    const [t, b] = basis(n);
    const sorted = refs.slice().sort((p, q) => {
      const ip = insetIds[p.fi][p.corner];
      const iq = insetIds[q.fi][q.corner];
      const dp = sub(v3(built, ip), origin);
      const dq = sub(v3(built, iq), origin);
      return Math.atan2(dot(dp, b), dot(dp, t)) - Math.atan2(dot(dq, b), dot(dq, t));
    });
    const face = sorted.map((r) => insetIds[r.fi][r.corner]);
    if(rims.has(vi)){
      face.push(...rims.get(vi)!);
      const angle=(id:number)=>{const d=sub(v3(built,id),origin);return Math.atan2(dot(d,b),dot(d,t));};
      face.sort((a,b)=>angle(a)-angle(b));
    }
    built.faces.push(orientFace(built, face, n));
  }
  return matchOrientation(mesh, weld(built, 1e-5));
}

export function loopCut(mesh: PolyMesh, faceIndex: number, corner: number, ratio = 0.5): { mesh: PolyMesh; error?: string } {
  if (!mesh.faces[faceIndex] || mesh.faces[faceIndex].length !== 4) {
    return { mesh: cloneMesh(mesh), error: "Loop cut needs a quad. Pick an edge on a four-sided face (cubes work; triangles do not)." };
  }
  const faces = mesh.faces.map((f) => f.slice());
  const pos = mesh.pos.slice();
  const splits = new Map<string, number>();
  const mid = (a: number, b: number) => {
    const key = edgeKey(a, b);
    const found = splits.get(key);
    if (found !== undefined) return found;
    const p = lerp(v3({ pos, faces }, a), v3({ pos, faces }, b), ratio);
    const id = addV(pos, p);
    splits.set(key, id);
    return id;
  };
  const crossed: { fi: number; corner: number }[] = [];
  const seen = new Set<number>();
  let fi = faceIndex;
  let c = ((corner % 4) + 4) % 4;
  for (let guard = 0; guard < faces.length + 2; guard++) {
    if (seen.has(fi)) break;
    const f = faces[fi];
    if (!f || f.length !== 4) break;
    seen.add(fi);
    crossed.push({ fi, corner: c });
    const opp = (c + 2) % 4;
    const a = f[opp];
    const b = f[(opp + 1) % 4];
    let next = -1;
    let nextCorner = 0;
    for (let j = 0; j < faces.length; j++) {
      if (j === fi) continue;
      const g = faces[j];
      for (let k = 0; k < g.length; k++) {
        const u = g[k];
        const w = g[(k + 1) % g.length];
        if ((u === a && w === b) || (u === b && w === a)) {
          next = j;
          nextCorner = k;
          break;
        }
      }
      if (next >= 0) break;
    }
    if (next < 0) break;
    fi = next;
    c = nextCorner;
  }
  if (crossed.length === 0) return { mesh: cloneMesh(mesh), error: "Could not find a loop from that edge." };
  const loops = mesh.uvs?.slice();
  const extras: number[][] = [];
  for (const hit of crossed) {
    const f = faces[hit.fi];
    const i0 = hit.corner;
    const v0 = f[i0];
    const v1 = f[(i0 + 1) % 4];
    const v2 = f[(i0 + 2) % 4];
    const v3 = f[(i0 + 3) % 4];
    const m0 = mid(v0, v1);
    const m1 = mid(v3, v2);
    const uv = mesh.uvs?.[hit.fi];
    if (uv && loops) {
      const [a,b,c,d] = [0,1,2,3].map(j=>uv[(i0+j)%4]);
      const mix = (x:number[],y:number[])=>x.map((v,i)=>v+(y[i]-v)*ratio);
      const ab=mix(a,b), dc=mix(d,c);
      loops[hit.fi]=[a,ab,dc,d];
      loops.push([ab,b,c,dc]);
    }
    faces[hit.fi] = [v0, m0, m1, v3];
    extras.push([m0, v1, v2, m1]);
  }
  return { mesh: { pos, faces: faces.concat(extras), uvs:loops } };
}

export function cutPlane(mesh: PolyMesh, point: Vec3, normal: Vec3): PolyMesh {
  const n = norm(normal);
  const pos = mesh.pos.slice();
  const sideOf = (i: number) => {
    const p = v3({ pos, faces: [] }, i);
    return dot(sub(p, point), n);
  };
  const sources=new Map<number,[number,number,number]>();
  const isect = new Map<string, number>();
  const intersection = (a: number, b: number) => {
    const key = edgeKey(a, b);
    const found = isect.get(key);
    if (found !== undefined) return found;
    const sa = sideOf(a);
    const sb = sideOf(b);
    const t = sa / (sa - sb);
    const p = lerp(v3({ pos, faces: [] }, a), v3({ pos, faces: [] }, b), t);
    const id = addV(pos, p);
    sources.set(id,[a,b,t]);
    isect.set(key, id);
    return id;
  };
  const faces: number[][] = [];
  const tol = 1e-6;
  const uvs:number[][][]|undefined=mesh.uvs?[]:undefined;
  for (const [fi,f] of mesh.faces.entries()) {
    const push=(face:number[])=>{
      faces.push(face);
      const loop=mesh.uvs?.[fi];
      if(loop)uvs?.push(face.map(i=>{
        const src=sources.get(i);
        if(!src)return loop[f.indexOf(i)];
        const [a,b,t]=src,x=loop[f.indexOf(a)],y=loop[f.indexOf(b)];
        return x.map((v,j)=>v+(y[j]-v)*t);
      }));
    };
    const sides = f.map((i) => sideOf(i));
    let crosses = false;
    for (let i = 0; i < f.length; i++) {
      const j = (i + 1) % f.length;
      if ((sides[i] > tol && sides[j] < -tol) || (sides[i] < -tol && sides[j] > tol)) crosses = true;
    }
    if (!crosses) {
      push(f.slice());
      continue;
    }
    const above: number[] = [];
    const below: number[] = [];
    for (let i = 0; i < f.length; i++) {
      const j = (i + 1) % f.length;
      const si = sides[i];
      const sj = sides[j];
      if (si >= -tol) above.push(f[i]);
      if (si <= tol) below.push(f[i]);
      if ((si > tol && sj < -tol) || (si < -tol && sj > tol)) {
        const id = intersection(f[i], f[j]);
        above.push(id);
        below.push(id);
      }
    }
    const clean = (poly: number[]) => {
      const out: number[] = [];
      for (const id of poly) if (out[out.length - 1] !== id) out.push(id);
      if (out.length > 1 && out[0] === out[out.length - 1]) out.pop();
      return out.length >= 3 ? out : null;
    };
    const A = clean(above);
    const B = clean(below);
    if (A) push(A);
    if (B) push(B);
  }
  return { pos, faces,uvs };
}

function clusterMerge(mesh: PolyMesh, groups: number[][]): PolyMesh {
  const n = vertCount(mesh);
  const remap = new Array<number>(n);
  for (let i = 0; i < n; i++) remap[i] = i;
  const pos = mesh.pos.slice();
  for (const g of groups) {
    if (g.length < 2) continue;
    const keep = Math.min(...g);
    let x = 0, y = 0, z = 0;
    for (const i of g) {
      x += pos[i * 3];
      y += pos[i * 3 + 1];
      z += pos[i * 3 + 2];
    }
    setV(pos, keep, [x / g.length, y / g.length, z / g.length]);
    for (const i of g) remap[i] = keep;
  }
  const faces: number[][] = [];
  for (const f of mesh.faces) {
    const nf: number[] = [];
    for (const i of f) {
      const r = remap[i];
      if (nf[nf.length - 1] !== r) nf.push(r);
    }
    if (nf.length > 1 && nf[0] === nf[nf.length - 1]) nf.pop();
    if (nf.length >= 3 && new Set(nf).size >= 3) faces.push(nf);
  }
  return compact({ pos, faces });
}

export function mergeVerts(mesh: PolyMesh, indices: number[]): PolyMesh {
  const uniq = [...new Set(indices)].filter((i) => i >= 0 && i < vertCount(mesh));
  if (uniq.length < 2) return cloneMesh(mesh);
  return clusterMerge(mesh, [uniq]);
}

export function weld(mesh: PolyMesh, threshold: number): PolyMesh {
  const n = vertCount(mesh);
  const cell = Math.max(threshold, 1e-8);
  const grid = new Map<string, number[]>();
  const parent = Array.from({ length: n }, (_, i) => i);
  const find = (i: number) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const union = (a: number, b: number) => {
    const pa = find(a);
    const pb = find(b);
    if (pa !== pb) parent[pb] = pa;
  };
  const keyOf = (x: number, y: number, z: number) => `${x},${y},${z}`;
  for (let i = 0; i < n; i++) {
    const cx = Math.floor(mesh.pos[i * 3] / cell);
    const cy = Math.floor(mesh.pos[i * 3 + 1] / cell);
    const cz = Math.floor(mesh.pos[i * 3 + 2] / cell);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(keyOf(cx + dx, cy + dy, cz + dz));
          if (!bucket) continue;
          for (const j of bucket) {
            const d = Math.hypot(
              mesh.pos[i * 3] - mesh.pos[j * 3],
              mesh.pos[i * 3 + 1] - mesh.pos[j * 3 + 1],
              mesh.pos[i * 3 + 2] - mesh.pos[j * 3 + 2],
            );
            if (d <= threshold) union(i, j);
          }
        }
      }
    }
    const k = keyOf(cx, cy, cz);
    const arr = grid.get(k) ?? [];
    arr.push(i);
    grid.set(k, arr);
  }
  const groups = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const g = groups.get(r) ?? [];
    g.push(i);
    groups.set(r, g);
  }
  return clusterMerge(mesh, [...groups.values()].filter((g) => g.length > 1));
}

export function compact(mesh: PolyMesh): PolyMesh {
  const used = new Set<number>();
  for (const f of mesh.faces) for (const i of f) used.add(i);
  const map = new Map<number, number>();
  const pos: number[] = [];
  for (let i = 0; i < vertCount(mesh); i++) {
    if (!used.has(i)) continue;
    map.set(i, (pos.length / 3) | 0);
    pos.push(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
  }
  const faces = mesh.faces
    .map((f) => f.map((i) => map.get(i)!))
    .filter((f) => f.length >= 3 && new Set(f).size >= 3);
  return { pos, faces };
}

export function deleteFaces(mesh: PolyMesh, faceIndices: number[]): PolyMesh {
  const drop = new Set(faceIndices);
  return compact({
    pos: mesh.pos.slice(),
    faces: mesh.faces.filter((_, i) => !drop.has(i)),
    uvs: mesh.uvs?.filter((_, i) => !drop.has(i)),
  });
}

export function deleteVerts(mesh: PolyMesh, indices: number[]): PolyMesh {
  const drop = new Set(indices);
  return compact({
    pos: mesh.pos.slice(),
    faces: mesh.faces.filter((f) => !f.some((i) => drop.has(i))),
  });
}

export function dissolveEdges(mesh: PolyMesh, edges: [number, number][]): PolyMesh {
  let faces = mesh.faces.map((f) => f.slice());
  for (const [a, b] of edges) {
    const hits: number[] = [];
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      for (let k = 0; k < f.length; k++) {
        const u = f[k];
        const w = f[(k + 1) % f.length];
        if ((u === a && w === b) || (u === b && w === a)) hits.push(i);
      }
    }
    if (hits.length !== 2) continue;
    const [i0, i1] = hits;
    const f0 = faces[i0];
    const f1 = faces[i1];
    const cut = (f: number[]) => {
      const out: number[] = [];
      for (let k = 0; k < f.length; k++) {
        const u = f[k];
        const w = f[(k + 1) % f.length];
        if ((u === a && w === b) || (u === b && w === a)) continue;
        out.push(u);
      }
      return out;
    };
    const merged = [...cut(f0), ...cut(f1)];
    const dedup: number[] = [];
    for (const v of merged) if (dedup[dedup.length - 1] !== v) dedup.push(v);
    if (dedup.length > 1 && dedup[0] === dedup[dedup.length - 1]) dedup.pop();
    if (new Set(dedup).size < 3) continue;
    const next = faces.filter((_, i) => i !== i0 && i !== i1);
    next.push(dedup);
    faces = next;
  }
  return compact({ pos: mesh.pos.slice(), faces });
}

export function ripFaces(mesh: PolyMesh, faceIndices: number[]): PolyMesh {
  const selected = new Set(faceIndices);
  const shared = new Set<number>();
  const inSel = new Set<number>();
  const inRest = new Set<number>();
  mesh.faces.forEach((f, fi) => {
    for (const v of f) (selected.has(fi) ? inSel : inRest).add(v);
  });
  for (const v of inSel) if (inRest.has(v)) shared.add(v);
  const pos = mesh.pos.slice();
  const map = new Map<number, number>();
  for (const v of shared) map.set(v, addV(pos, v3(mesh, v)));
  const faces = mesh.faces.map((f, fi) => (selected.has(fi) ? f.map((v) => map.get(v) ?? v) : f.slice()));
  return { pos, faces };
}

export function separateFaces(mesh: PolyMesh, faceIndices: number[]): { keep: PolyMesh; split: PolyMesh } {
  const selected = new Set(faceIndices);
  const keepFaces = mesh.faces.filter((_, i) => !selected.has(i));
  const splitFaces = mesh.faces.filter((_, i) => selected.has(i));
  return {
    keep: compact({ pos: mesh.pos.slice(), faces: keepFaces }),
    split: compact({ pos: mesh.pos.slice(), faces: splitFaces }),
  };
}

function neighborMap(mesh: PolyMesh): number[][] {
  const n = vertCount(mesh);
  const sets = Array.from({ length: n }, () => new Set<number>());
  for (const f of mesh.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      sets[a].add(b);
      sets[b].add(a);
    }
  }
  return sets.map((s) => [...s]);
}

export function laplacianSmooth(mesh: PolyMesh, indices: number[] | null, factor: number, iterations = 1): PolyMesh {
  const pos = mesh.pos.slice();
  const neigh = neighborMap(mesh);
  const set = indices ? new Set(indices) : null;
  const f = Math.min(1, Math.max(0, factor));
  for (let it = 0; it < iterations; it++) {
    const next = pos.slice();
    for (let i = 0; i < vertCount(mesh); i++) {
      if (set && !set.has(i)) continue;
      const nb = neigh[i];
      if (nb.length === 0) continue;
      let x = 0, y = 0, z = 0;
      for (const j of nb) {
        x += pos[j * 3];
        y += pos[j * 3 + 1];
        z += pos[j * 3 + 2];
      }
      x /= nb.length; y /= nb.length; z /= nb.length;
      next[i * 3] = pos[i * 3] + (x - pos[i * 3]) * f;
      next[i * 3 + 1] = pos[i * 3 + 1] + (y - pos[i * 3 + 1]) * f;
      next[i * 3 + 2] = pos[i * 3 + 2] + (z - pos[i * 3 + 2]) * f;
    }
    for(let i=0;i<pos.length;i++)pos[i]=next[i];
  }
  return { pos, faces: mesh.faces.map((face) => face.slice()), uvs: mesh.uvs };
}

export function catmullClark(mesh: PolyMesh): PolyMesh {
  const faces = mesh.faces;
  const n = vertCount(mesh);
  const facePoint: Vec3[] = faces.map((f) => faceCentroid(mesh, f));
  const edgeFaces = new Map<string, number[]>();
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let i = 0; i < f.length; i++) {
      const key = edgeKey(f[i], f[(i + 1) % f.length]);
      const arr = edgeFaces.get(key) ?? [];
      arr.push(fi);
      edgeFaces.set(key, arr);
    }
  }
  const edgePoint = new Map<string, Vec3>();
  for (const [key, fis] of edgeFaces) {
    const [as, bs] = key.split(":");
    const a = Number(as);
    const b = Number(bs);
    const mid = lerp(v3(mesh, a), v3(mesh, b), 0.5);
    if (fis.length === 2) {
      edgePoint.set(key, mul(add(add(mid, facePoint[fis[0]]), facePoint[fis[1]]), 0.25) as unknown as Vec3);
      const fp = add(facePoint[fis[0]], facePoint[fis[1]]);
      edgePoint.set(key, mul(add(add(v3(mesh, a), v3(mesh, b)), fp), 0.25));
    } else {
      edgePoint.set(key, mid);
    }
  }
  const vertFaces: number[][] = Array.from({ length: n }, () => []);
  const vertEdges: string[][] = Array.from({ length: n }, () => []);
  faces.forEach((f, fi) => {
    for (let i = 0; i < f.length; i++) {
      vertFaces[f[i]].push(fi);
      vertEdges[f[i]].push(edgeKey(f[i], f[(i + 1) % f.length]));
    }
  });
  const boundary = new Set<number>();
  for (const [key, fis] of edgeFaces) {
    if (fis.length < 2) {
      const [as, bs] = key.split(":");
      boundary.add(Number(as));
      boundary.add(Number(bs));
    }
  }
  const newVert: Vec3[] = [];
  for (let i = 0; i < n; i++) {
    const P = v3(mesh, i);
    if (boundary.has(i)) {
      const bEdges = vertEdges[i].filter((k) => (edgeFaces.get(k)?.length ?? 0) < 2);
      if (bEdges.length === 2) {
        const mids = bEdges.map((k) => {
          const [as, bs] = k.split(":");
          return lerp(v3(mesh, Number(as)), v3(mesh, Number(bs)), 0.5);
        });
        newVert.push(add(mul(P, 0.75), mul(add(mids[0], mids[1]), 0.125)));
      } else newVert.push(P);
      continue;
    }
    const vf = vertFaces[i];
    const valence = vf.length || 1;
    let F: Vec3 = [0, 0, 0];
    for (const fi of vf) F = add(F, facePoint[fi]);
    F = mul(F, 1 / valence);
    let R: Vec3 = [0, 0, 0];
    const uniqueEdges = [...new Set(vertEdges[i])];
    for (const k of uniqueEdges) {
      const [as, bs] = k.split(":");
      R = add(R, lerp(v3(mesh, Number(as)), v3(mesh, Number(bs)), 0.5));
    }
    R = mul(R, 1 / (uniqueEdges.length || 1));
    newVert.push(add(add(F, mul(R, 2)), mul(P, valence - 3)).map((x) => x / valence) as Vec3);
  }
  const pos: number[] = [];
  const facePointIndex = facePoint.map((p) => addV(pos, p));
  const edgePointIndex = new Map<string, number>();
  for (const [k, p] of edgePoint) edgePointIndex.set(k, addV(pos, p));
  const vertIndex = newVert.map((p) => addV(pos, p));
  const outFaces: number[][] = [];
  for (let fi = 0; fi < faces.length; fi++) {
    const f = faces[fi];
    for (let i = 0; i < f.length; i++) {
      const v = f[i];
      const prev = f[(i - 1 + f.length) % f.length];
      const next = f[(i + 1) % f.length];
      const epPrev = edgePointIndex.get(edgeKey(prev, v))!;
      const epNext = edgePointIndex.get(edgeKey(v, next))!;
      outFaces.push([facePointIndex[fi], epPrev, vertIndex[v], epNext]);
    }
  }
  return matchOrientation(mesh, { pos, faces: outFaces });
}

export function mirrorMesh(mesh: PolyMesh, axis: 0 | 1 | 2, tolerance = 1e-4): PolyMesh {
  const pos = mesh.pos.slice();
  const n = vertCount(mesh);
  const map = new Array<number>(n);
  for (let i = 0; i < n; i++) {
    if (Math.abs(pos[i * 3 + axis]) <= tolerance) {
      map[i] = i;
      pos[i * 3 + axis] = 0;
      continue;
    }
    const p = v3({ pos, faces: [] }, i);
    p[axis] = -p[axis];
    map[i] = addV(pos, p);
  }
  const faces = mesh.faces.map((f) => f.slice());
  for (const f of mesh.faces) {
    if (f.every((i) => Math.abs(mesh.pos[i * 3 + axis]) <= tolerance)) continue;
    faces.push(f.map((i) => map[i]).reverse());
  }
  return weld({ pos, faces }, Math.max(tolerance * 2, 1e-5));
}

export function arrayMesh(mesh: PolyMesh, count: number, offset: Vec3): PolyMesh {
  const c = Math.max(1, Math.min(30, Math.floor(count)));
  const pos = mesh.pos.slice();
  const faces = mesh.faces.map((f) => f.slice());
  const base = vertCount(mesh);
  for (let i = 1; i < c; i++) {
    const delta = mul(offset, i);
    for (let v = 0; v < base; v++) {
      addV(pos, add(v3(mesh, v), delta));
    }
    for (const f of mesh.faces) faces.push(f.map((idx) => idx + base * i));
  }
  return {pos,faces,uvs:mesh.uvs?Array.from({length:c},()=>mesh.uvs!).flat():undefined};
}

export function solidify(mesh: PolyMesh, thickness: number): PolyMesh {
  const vn = vertexNormals(mesh);
  const n = vertCount(mesh);
  const pos = mesh.pos.slice();
  for (let i = 0; i < n; i++) {
    pos.push(
      mesh.pos[i * 3] - vn[i * 3] * thickness,
      mesh.pos[i * 3 + 1] - vn[i * 3 + 1] * thickness,
      mesh.pos[i * 3 + 2] - vn[i * 3 + 2] * thickness,
    );
  }
  const faces: number[][] = mesh.faces.map((f) => f.slice());
  for (const f of mesh.faces) faces.push(f.map((i) => i + n).reverse());
  const edgeCount = new Map<string, { a: number; b: number; count: number }>();
  for (const f of mesh.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const key = edgeKey(a, b);
      const rec = edgeCount.get(key) ?? { a, b, count: 0 };
      rec.count++;
      rec.a = a;
      rec.b = b;
      edgeCount.set(key, rec);
    }
  }
  for (const rec of edgeCount.values()) {
    if (rec.count !== 1) continue;
    faces.push([rec.a, rec.b, rec.b + n, rec.a + n]);
  }
  return { pos, faces };
}

export function decimate(mesh: PolyMesh, ratio: number): PolyMesh {
  const r = Math.min(1, Math.max(0.05, ratio));
  if (r > 0.98) return cloneMesh(mesh);
  let min = [Infinity, Infinity, Infinity];
  let max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.pos.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], mesh.pos[i + k]);
      max[k] = Math.max(max[k], mesh.pos[i + k]);
    }
  }
  const diag = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) || 1;
  const target = Math.max(8, Math.floor(vertCount(mesh) * r));
  let tol = diag * (1 - r) * 0.15;
  let current = cloneMesh(mesh);
  for (let step = 0; step < 8 && vertCount(current) > target; step++) {
    current = weld(current, tol);
    tol *= 1.6;
  }
  return current;
}

function hash3(ix: number, iy: number, iz: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(iz, 1274126177);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

function valueNoise(x: number, y: number, z: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y), z0 = Math.floor(z);
  const tx = x - x0, ty = y - y0, tz = z - z0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const sz = tz * tz * (3 - 2 * tz);
  let acc = 0;
  for (let dz = 0; dz <= 1; dz++) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = 0; dx <= 1; dx++) {
        const w = (dx ? sx : 1 - sx) * (dy ? sy : 1 - sy) * (dz ? sz : 1 - sz);
        acc += hash3(x0 + dx, y0 + dy, z0 + dz) * w;
      }
    }
  }
  return acc * 2 - 1;
}

export function displace(mesh: PolyMesh, strength: number, scale: number): PolyMesh {
  const vn = vertexNormals(mesh);
  const pos = mesh.pos.slice();
  const s = scale || 1;
  for (let i = 0; i < vertCount(mesh); i++) {
    const nrm = valueNoise(pos[i * 3] * s, pos[i * 3 + 1] * s, pos[i * 3 + 2] * s);
    pos[i * 3] += vn[i * 3] * nrm * strength;
    pos[i * 3 + 1] += vn[i * 3 + 1] * nrm * strength;
    pos[i * 3 + 2] += vn[i * 3 + 2] * nrm * strength;
  }
  return { pos, faces: mesh.faces.map((f) => f.slice()), uvs: mesh.uvs };
}

export function triangulateMesh(mesh: PolyMesh): PolyMesh {
  const faces: number[][] = [];
  const uvs: number[][][] | undefined = mesh.uvs ? [] : undefined;
  mesh.faces.forEach((f, i) => {
    for (let k = 1; k < f.length - 1; k++) {
      faces.push([f[0], f[k], f[k + 1]]);
      const loop = mesh.uvs?.[i];
      if (loop) uvs?.push([loop[0], loop[k], loop[k + 1]]);
    }
  });
  return { pos: mesh.pos.slice(), faces, uvs };
}

export function simpleDeform(mesh: PolyMesh, kind: "bend" | "twist" | "taper", angle: number, axis: 0 | 1 | 2): PolyMesh {
  const pos = mesh.pos.slice();
  let min = Infinity, max = -Infinity;
  for (let i = 0; i < vertCount(mesh); i++) {
    const c = pos[i * 3 + axis];
    min = Math.min(min, c);
    max = Math.max(max, c);
  }
  const span = Math.max(1e-4, max - min);
  for (let i = 0; i < vertCount(mesh); i++) {
    const p: Vec3 = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const t = (p[axis] - min) / span;
    if (kind === "twist") {
      const a = angle * (t - 0.5);
      const c = Math.cos(a), s = Math.sin(a);
      const axes = [0, 1, 2].filter((k) => k !== axis) as [number, number];
      const x = p[axes[0]], y = p[axes[1]];
      p[axes[0]] = x * c - y * s;
      p[axes[1]] = x * s + y * c;
    } else if (kind === "taper") {
      const f = 1 + angle * (t - 0.5);
      for (const k of [0, 1, 2]) if (k !== axis) p[k] *= f;
    } else {
      const a = angle * (t - 0.5);
      const c = Math.cos(a), s = Math.sin(a);
      const axes = [0, 1, 2].filter((k) => k !== axis) as [number, number];
      const x = p[axes[0]];
      p[axes[0]] = x * c;
      p[axis] = min + span * 0.5 + x * s + (p[axis] - (min + span * 0.5)) * c;
    }
    setV(pos, i, p);
  }
  return { pos, faces: mesh.faces.map((f) => f.slice()), uvs: mesh.uvs };
}

export function recalcOutward(mesh: PolyMesh): PolyMesh {
  const c = meshCentroid(mesh);
  const reverse: number[] = [];
  mesh.faces.forEach((f, i) => {
    if (dot(faceNormal(mesh, f), sub(faceCentroid(mesh, f), c)) < 0) reverse.push(i);
  });
  return flipFaces(mesh, reverse);
}

export function flipFaces(mesh: PolyMesh, faceIndices: number[] | null): PolyMesh {
  const set = faceIndices ? new Set(faceIndices) : null;
  return {
    pos: mesh.pos.slice(),
    faces: mesh.faces.map((f, i) => (!set || set.has(i) ? f.slice().reverse() : f.slice())),
    creaseAngle:mesh.creaseAngle,normalWeight:mesh.normalWeight,
    seams:mesh.seams?.slice(),mask:mesh.mask?.slice(),
    uvs: mesh.uvs?.map((loop, i) => !set || set.has(i) ? loop.slice().reverse() : loop.slice()),
  };
}

export function moveVerts(mesh: PolyMesh, indices: number[], delta: Vec3, weights?: Map<number, number>): PolyMesh {
  const pos = mesh.pos.slice();
  const apply = (i: number, w: number) => {
    pos[i * 3] += delta[0] * w;
    pos[i * 3 + 1] += delta[1] * w;
    pos[i * 3 + 2] += delta[2] * w;
  };
  if (weights) {
    for (const [i, w] of weights) apply(i, w);
  } else {
    for (const i of indices) apply(i, 1);
  }
  return { pos, faces: mesh.faces.map((f) => f.slice()), uvs: mesh.uvs };
}

export function transformMesh(mesh: PolyMesh, matrix: number[]): PolyMesh {
  const pos = mesh.pos.slice();
  const e = matrix;
  for (let i = 0; i < pos.length; i += 3) {
    const x = pos[i], y = pos[i + 1], z = pos[i + 2];
    pos[i] = e[0] * x + e[4] * y + e[8] * z + e[12];
    pos[i + 1] = e[1] * x + e[5] * y + e[9] * z + e[13];
    pos[i + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
  }
  return { ...mesh,pos, faces: mesh.faces.map((f) => f.slice()) };
}

export function joinMeshes(meshes: PolyMesh[]): PolyMesh {
  const pos: number[] = [];
  const faces: number[][] = [];
  for (const m of meshes) {
    const base = (pos.length / 3) | 0;
    for(const x of m.pos)pos.push(x);
    for (const f of m.faces) faces.push(f.map((i) => i + base));
  }
  return {pos,faces,uvs:meshes.every(m=>m.uvs)?meshes.flatMap(m=>m.uvs!):undefined};
}

export function boxUnwrap(mesh: PolyMesh): PolyMesh {
  const uvs: number[][][] = [];
  for (const f of mesh.faces) {
    const n = faceNormal(mesh, f);
    const ax = Math.abs(n[0]), ay = Math.abs(n[1]), az = Math.abs(n[2]);
    const loop: [number, number][] = [];
    for (const i of f) {
      const x = mesh.pos[i * 3], y = mesh.pos[i * 3 + 1], z = mesh.pos[i * 3 + 2];
      if (ax >= ay && ax >= az) loop.push([y, z]);
      else if (ay >= ax && ay >= az) loop.push([x, z]);
      else loop.push([x, y]);
    }
    uvs.push(loop);
  }
  return { pos: mesh.pos.slice(), faces: mesh.faces.map((f) => f.slice()), uvs };
}

export function coplanarToQuads(mesh: PolyMesh, angleTol = 0.02): PolyMesh {
  let faces = mesh.faces.map((f) => f.slice());
  const used = new Set<number>();
  const next: number[][] = [];
  const pairs: [number, number][] = [];
  const edgeOwners = new Map<string, number[]>();
  faces.forEach((f, fi) => {
    if (f.length !== 3) return;
    for (let i = 0; i < 3; i++) {
      const key = edgeKey(f[i], f[(i + 1) % 3]);
      const arr = edgeOwners.get(key) ?? [];
      arr.push(fi);
      edgeOwners.set(key, arr);
    }
  });
  for (const owners of edgeOwners.values()) {
    if (owners.length !== 2) continue;
    const [a, b] = owners;
    if (used.has(a) || used.has(b)) continue;
    const na = faceNormal(mesh, faces[a]);
    const nb = faceNormal(mesh, faces[b]);
    if (dot(na, nb) < 1 - angleTol) continue;
    used.add(a);
    used.add(b);
    pairs.push([a, b]);
  }
  const merged = new Set<number>();
  for (const [a, b] of pairs) {
    const fa = faces[a];
    const fb = faces[b];
    const shared = fa.filter((v) => fb.includes(v));
    if (shared.length !== 2) continue;
    const quad = [...fa, ...fb.filter((v) => !shared.includes(v) || fa.indexOf(v) === -1)];
    const ordered: number[] = [];
    const all = [...fa, ...fb];
    for (const v of all) if (!ordered.includes(v)) ordered.push(v);
    if (ordered.length === 4) {
      next.push(ordered);
      merged.add(a);
      merged.add(b);
    }
  }
  for (let i = 0; i < faces.length; i++) if (!merged.has(i)) next.push(faces[i]);
  return { pos: mesh.pos.slice(), faces: next };
}

export function edgeList(mesh: PolyMesh): [number, number][] {
  const seen = new Set<string>();
  const edges: [number, number][] = [];
  for (const f of mesh.faces) {
    for (let i = 0; i < f.length; i++) {
      const a = f[i];
      const b = f[(i + 1) % f.length];
      const key = edgeKey(a, b);
      if (seen.has(key)) continue;
      seen.add(key);
      edges.push(a < b ? [a, b] : [b, a]);
    }
  }
  return edges;
}

export function topologyInfo(mesh: PolyMesh): { triFaces: number[]; ngonFaces: number[]; poleVerts: number[] } {
  const triFaces: number[] = [];
  const ngonFaces: number[] = [];
  mesh.faces.forEach((f, i) => {
    if (f.length === 3) triFaces.push(i);
    else if (f.length > 4) ngonFaces.push(i);
  });
  const valence = new Map<number, number>();
  for (const [a, b] of edgeList(mesh)) {
    valence.set(a, (valence.get(a) ?? 0) + 1);
    valence.set(b, (valence.get(b) ?? 0) + 1);
  }
  const poleVerts: number[] = [];
  for (const [v, c] of valence) if (c !== 4) poleVerts.push(v);
  return { triFaces, ngonFaces, poleVerts };
}

export type RenderArrays = {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  colors: Float32Array;
  triFace: Uint32Array;
};

export function buildRenderArrays(mesh: PolyMesh, smooth: boolean, ao: boolean): RenderArrays {
  const vn = smooth ? vertexNormals(mesh) : null;
  const crease=mesh.creaseAngle
  const adjacency=vn&&crease!==undefined?Array.from({length:vertCount(mesh)},()=>[] as Vec3[]):null
  if(adjacency)for(const face of mesh.faces){const n=faceNormal(mesh,face);for(const v of face)adjacency[v].push(n)}
  const aoV = ao ? vertexAO(mesh) : null;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const triFace: number[] = [];
  for (let fi = 0; fi < mesh.faces.length; fi++) {
    const f = mesh.faces[fi];
    if (f.length < 3) continue;
    const fn = faceNormal(mesh, f);
    for (let k = 1; k < f.length - 1; k++) {
      const corners = [0, k, k + 1];
      for (const c of corners) {
        const vi = f[c];
        positions.push(mesh.pos[vi * 3], mesh.pos[vi * 3 + 1], mesh.pos[vi * 3 + 2]);
        if(adjacency){
          const sum:Vec3=[0,0,0]
          for(const n of adjacency[vi])if(dot(n,fn)>=Math.cos(crease!)-1e-8)for(let j=0;j<3;j++)sum[j]+=n[j]
          normals.push(...norm(sum))
        }
        else if (vn) normals.push(vn[vi * 3], vn[vi * 3 + 1], vn[vi * 3 + 2]);
        else normals.push(fn[0], fn[1], fn[2]);
        const uv = mesh.uvs?.[fi]?.[c];
        if (uv) uvs.push(uv[0], uv[1]);
        else {
          const x = mesh.pos[vi * 3], y = mesh.pos[vi * 3 + 1], z = mesh.pos[vi * 3 + 2];
          const ax = Math.abs(fn[0]), ay = Math.abs(fn[1]), az = Math.abs(fn[2]);
          if (ax >= ay && ax >= az) uvs.push(y, z);
          else if (ay >= ax && ay >= az) uvs.push(x, z);
          else uvs.push(x, y);
        }
        const shade=(aoV?aoV[vi]:1)*(1-.85*(mesh.mask?.[vi]??0));
        colors.push(shade, shade, shade);
      }
      triFace.push(fi);
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: new Float32Array(normals),
    uvs: new Float32Array(uvs),
    colors: new Float32Array(colors),
    triFace: Uint32Array.from(triFace),
  };
}

export function meshFromBuffers(positions: ArrayLike<number>, index: ArrayLike<number> | null): PolyMesh {
  const pos = Array.from(positions);
  const faces: number[][] = [];
  if (index) {
    for (let i = 0; i < index.length; i += 3) faces.push([index[i], index[i + 1], index[i + 2]]);
  } else {
    const n = (pos.length / 3) | 0;
    for (let i = 0; i < n; i += 3) faces.push([i, i + 1, i + 2]);
  }
  return weld({ pos, faces }, 1e-5);
}

export function proportionalWeights(mesh: PolyMesh, selected: number[], radius: number, falloff="smooth"): Map<number, number> {
  const weights = new Map<number, number>();
  if (radius <= EPS) {
    for (const i of selected) weights.set(i, 1);
    return weights;
  }
  const n = vertCount(mesh);
  for (let i = 0; i < n; i++) {
    let best = Infinity;
    for (const s of selected) {
      const d = Math.hypot(
        mesh.pos[i * 3] - mesh.pos[s * 3],
        mesh.pos[i * 3 + 1] - mesh.pos[s * 3 + 1],
        mesh.pos[i * 3 + 2] - mesh.pos[s * 3 + 2],
      );
      if (d < best) best = d;
    }
    if (best <= radius) {
      const t = 1 - best / radius;
      weights.set(i,falloff==="constant"?1:falloff==="linear"?t:falloff==="sharp"?t*t:t*t*(3-2*t));
    }
  }
  for (const i of selected) weights.set(i, 1);
  return weights;
}

export function symmetryPartners(mesh: PolyMesh, axis: 0 | 1 | 2, tol = 1e-3): Int32Array {
  const n = vertCount(mesh);
  const map = new Int32Array(n).fill(-1);
  const cell = Math.max(tol, 1e-4);
  const grid = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = `${Math.round(mesh.pos[i * 3] / cell)},${Math.round(mesh.pos[i * 3 + 1] / cell)},${Math.round(mesh.pos[i * 3 + 2] / cell)}`;
    const arr = grid.get(k) ?? [];
    arr.push(i);
    grid.set(k, arr);
  }
  for (let i = 0; i < n; i++) {
    const p = v3(mesh, i);
    p[axis] = -p[axis];
    const cx = Math.round(p[0] / cell);
    const cy = Math.round(p[1] / cell);
    const cz = Math.round(p[2] / cell);
    let best = -1;
    let bestD = tol * tol;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (let dz = -1; dz <= 1; dz++) {
          const bucket = grid.get(`${cx + dx},${cy + dy},${cz + dz}`);
          if (!bucket) continue;
          for (const j of bucket) {
            const d =
              (mesh.pos[j * 3] - p[0]) ** 2 +
              (mesh.pos[j * 3 + 1] - p[1]) ** 2 +
              (mesh.pos[j * 3 + 2] - p[2]) ** 2;
            if (d <= bestD) {
              bestD = d;
              best = j;
            }
          }
        }
      }
    }
    map[i] = best;
  }
  return map;
}
