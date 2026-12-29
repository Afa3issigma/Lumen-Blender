import * as THREE from "three";
import { applyModifier } from "./modifiers";
import { cloneMesh, transformMesh, type PolyMesh, type Vec3 } from "./mesh";
import type { Bone, Doc, SceneObject } from "./types";

const up = new THREE.Vector3(0, 1, 0);

function eulerQuat(r: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], "XYZ"));
}

function boneBasis(head: Vec3, tail: Vec3, twist: Vec3): THREE.Matrix4 {
  const dir = new THREE.Vector3(tail[0] - head[0], tail[1] - head[1], tail[2] - head[2]);
  if (dir.lengthSq() < 1e-10) dir.set(0, 1, 0);
  dir.normalize();
  const align = new THREE.Quaternion().setFromUnitVectors(up, dir);
  const twistQ = eulerQuat(twist);
  align.multiply(twistQ);
  return new THREE.Matrix4().compose(new THREE.Vector3(head[0], head[1], head[2]), align, new THREE.Vector3(1, 1, 1));
}

export function posedBones(bones: Bone[]): Map<string, { head: Vec3; tail: Vec3 }> {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const cache = new Map<string, { head: Vec3; tail: Vec3 }>();
  const accum = new Map<string, THREE.Quaternion>();
  function quatOf(b: Bone): THREE.Quaternion {
    const hit = accum.get(b.id);
    if (hit) return hit;
    const local = eulerQuat(b.rotation);
    const parent = b.parentId ? byId.get(b.parentId) : undefined;
    const q = parent ? quatOf(parent).clone().multiply(local) : local;
    accum.set(b.id, q);
    return q;
  }
  function pose(b: Bone): { head: Vec3; tail: Vec3 } {
    const hit = cache.get(b.id);
    if (hit) return hit;
    const parent = b.parentId ? byId.get(b.parentId) : undefined;
    const rest = new THREE.Vector3(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]);
    const dir = rest.clone().applyQuaternion(quatOf(b));
    const head: Vec3 = parent ? pose(parent).tail : [b.head[0], b.head[1], b.head[2]];
    const tail: Vec3 = [head[0] + dir.x, head[1] + dir.y, head[2] + dir.z];
    const res = { head, tail };
    cache.set(b.id, res);
    return res;
  }
  for (const b of bones) pose(b);
  return cache;
}

function skinMesh(mesh: PolyMesh, bones: Bone[], skin: { boneId: string; weight: number }[][]): PolyMesh {
  const posed = posedBones(bones);
  const byId = new Map(bones.map((b) => [b.id, b]));
  const mats = new Map<string, THREE.Matrix4>();
  for (const b of bones) {
    const pose = posed.get(b.id);
    if (!pose) continue;
    const restM = boneBasis(b.head, b.tail, [0, 0, 0]);
    const poseM = boneBasis(pose.head, pose.tail, [0, 0, 0]);
    mats.set(b.id, poseM.multiply(restM.clone().invert()));
  }
  const pos = mesh.pos.slice();
  const v = new THREE.Vector3();
  const acc = new THREE.Vector3();
  for (let i = 0; i < skin.length && i < pos.length / 3; i++) {
    const weights = skin[i];
    if (!weights || weights.length === 0) continue;
    acc.set(0, 0, 0);
    v.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
    let wsum = 0;
    for (const w of weights) {
      if (!byId.has(w.boneId) || !mats.has(w.boneId)) continue;
      const t = v.clone().applyMatrix4(mats.get(w.boneId)!);
      acc.addScaledVector(t, w.weight);
      wsum += w.weight;
    }
    if (wsum <= 1e-6) continue;
    pos[i * 3] = acc.x / wsum;
    pos[i * 3 + 1] = acc.y / wsum;
    pos[i * 3 + 2] = acc.z / wsum;
  }
  return { pos, faces: mesh.faces.map((f) => f.slice()), uvs: mesh.uvs };
}

export function objectMatrixElements(obj: SceneObject): number[] {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...obj.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(obj.rotation[0], obj.rotation[1], obj.rotation[2], "XYZ")),
    new THREE.Vector3(...obj.scale),
  );
  return m.elements.slice();
}

export function worldMesh(obj: SceneObject, mesh: PolyMesh): PolyMesh {
  return transformMesh(mesh, objectMatrixElements(obj));
}

export function evaluateMesh(obj: SceneObject, doc: Doc, opts?: { skipBoolean?: boolean; applySkin?: boolean }): PolyMesh {
  const asset = obj.geometryId ? doc.geometries[obj.geometryId] : undefined;
  if (!asset) return { pos: [], faces: [] };
  let mesh = cloneMesh(asset.mesh);
  const resolve = (id: string) => {
    const target = doc.objects.find((o) => o.id === id);
    if (!target || !target.geometryId) return null;
    const local = evaluateMesh(target, doc, { skipBoolean: true, applySkin: true });
    const world = worldMesh(target, local);
    const inv = new THREE.Matrix4().fromArray(objectMatrixElements(obj)).invert();
    return transformMesh(world, inv.elements);
  };
  for (const mod of obj.modifiers) {
    if (opts?.skipBoolean && mod.type === "boolean") continue;
    mesh = applyModifier(mod, mesh, resolve);
  }
  if (opts?.applySkin !== false && obj.armatureId && obj.skin) {
    const arm = doc.objects.find((o) => o.id === obj.armatureId && o.kind === "armature");
    if (arm?.bones) mesh = skinMesh(mesh, arm.bones, obj.skin);
  }
  return mesh;
}

export function nearestBoneWeights(mesh: PolyMesh, bones: Bone[]): { boneId: string; weight: number }[][] {
  const posed = bones.map((b) => ({ id: b.id, head: b.head, tail: b.tail }));
  return Array.from({ length: mesh.pos.length / 3 }, (_, i) => {
    const p = new THREE.Vector3(mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]);
    const scored = posed
      .map((b) => {
        const a = new THREE.Vector3(...b.head);
        const c = new THREE.Vector3(...b.tail);
        const ab = c.clone().sub(a);
        const len2 = Math.max(1e-8, ab.lengthSq());
        const t = Math.min(1, Math.max(0, p.clone().sub(a).dot(ab) / len2));
        const closest = a.add(ab.multiplyScalar(t));
        return { boneId: b.id, d: p.distanceTo(closest) };
      })
      .sort((a, b) => a.d - b.d)
      .slice(0, 2);
    const inv = scored.map((s) => ({ boneId: s.boneId, weight: 1 / (s.d + 0.05) }));
    const sum = inv.reduce((n, s) => n + s.weight, 0) || 1;
    return inv.map((s) => ({ boneId: s.boneId, weight: s.weight / sum }));
  });
}
