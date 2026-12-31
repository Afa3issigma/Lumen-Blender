import {sampleObject} from "./anim";
import {deformBinding} from "./skin";
import {ancestors} from "./hierarchy";
import * as THREE from "three";
import { applyModifier } from "./modifiers";
import { cloneMesh, transformMesh, type PolyMesh, type Vec3 } from "./mesh";
import type { Bone, Doc, SceneObject } from "./types";

function eulerQuat(r: Vec3): THREE.Quaternion {
  return new THREE.Quaternion().setFromEuler(new THREE.Euler(r[0], r[1], r[2], "XYZ"));
}

export function posedBones(bones: Bone[]): Map<string, { head: Vec3; tail: Vec3; orientation:THREE.Quaternion }> {
  const byId = new Map(bones.map((b) => [b.id, b]));
  const cache = new Map<string, { head: Vec3; tail: Vec3; orientation:THREE.Quaternion }>();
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
  function pose(b: Bone): { head: Vec3; tail: Vec3; orientation:THREE.Quaternion } {
    const hit = cache.get(b.id);
    if (hit) return hit;
    const parent = b.parentId ? byId.get(b.parentId) : undefined;
    const rest = new THREE.Vector3(b.tail[0] - b.head[0], b.tail[1] - b.head[1], b.tail[2] - b.head[2]);
    const dir = rest.clone().applyQuaternion(quatOf(b));
    const origin=new THREE.Vector3(...b.head).add(new THREE.Vector3(...(b.offset??[0,0,0])));
    if(parent)origin.sub(new THREE.Vector3(...parent.head)).applyQuaternion(quatOf(parent)).add(new THREE.Vector3(...pose(parent).head));
    const head=origin.toArray() as Vec3;
    const tail: Vec3 = [head[0] + dir.x, head[1] + dir.y, head[2] + dir.z];
    const res = { head, tail, orientation:quatOf(b) };
    cache.set(b.id, res);
    return res;
  }
  for (const b of bones) pose(b);
  return cache;
}

function skinMesh(mesh: PolyMesh, bones: Bone[], skin: { boneId: string; weight: number }[][], bind?: THREE.Matrix4, back?: THREE.Matrix4): PolyMesh {
  const posed = posedBones(bones);
  const byId = new Map(bones.map((b) => [b.id, b]));
  const mats = new Map<string, THREE.Matrix4>();
  for (const b of bones) {
    const pose = posed.get(b.id);
    if (!pose) continue;
    const local = new THREE.Matrix4().makeTranslation(-b.head[0],-b.head[1],-b.head[2]);
    mats.set(b.id, new THREE.Matrix4().makeRotationFromQuaternion(pose.orientation).setPosition(...pose.head).multiply(local));
  }
  if(bind&&back)for(const m of mats.values())m.premultiply(back).multiply(bind);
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
  return { ...mesh,pos };
}

export function objectMatrixElements(obj: SceneObject, doc?:Doc): number[] {
  const m = new THREE.Matrix4().compose(
    new THREE.Vector3(...obj.position),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(obj.rotation[0], obj.rotation[1], obj.rotation[2], "XYZ")),
    new THREE.Vector3(...obj.scale),
  );
  if (doc && obj.parentId) {
    const byId = new Map(doc.objects.map(o=>[o.id,o]));
    for (const parent of ancestors(obj,byId)) m.premultiply(new THREE.Matrix4().fromArray(objectMatrixElements(parent)));
  }
  return m.elements.slice();
}

export function worldMesh(obj: SceneObject, mesh: PolyMesh): PolyMesh {
  return transformMesh(mesh, objectMatrixElements(obj));
}

export function evaluateMesh(obj: SceneObject, doc: Doc, opts?: { skipBoolean?: boolean; applySkin?: boolean; posed?:Bone[];frame?:number }): PolyMesh {
  const asset = obj.geometryId ? doc.geometries[obj.geometryId] : undefined;
  if (!asset) return { pos: [], faces: [] };
  let mesh = cloneMesh(asset.mesh);
  const frame=opts?.frame;
  const cached=obj.cache;
  if(cached && frame!==undefined && cached.clip===(obj.clipName??"Timeline") && cached.rev===asset.rev){
    const pos=cached.frames[Math.max(0,Math.min(cached.frames.length-1,Math.round(frame-cached.start)))];
    if(pos?.length===mesh.pos.length)mesh.pos=pos.slice();
  }
  if(obj.shapes?.length){
    const weights=frame===undefined?{}:sampleObject(obj,frame,doc.settings.interp).shapes;
    for(const shape of obj.shapes){
      const w=weights[shape.id]??shape.weight;
      if(w && shape.delta.length===mesh.pos.length)for(let i=0;i<mesh.pos.length;i++)mesh.pos[i]+=w*shape.delta[i];
    }
  }
  if(opts?.applySkin!==false && obj.jointBinding) deformBinding(mesh,obj,doc,opts?.frame);
  if (opts?.applySkin !== false && obj.armatureId && obj.skin) {
    const arm = doc.objects.find((o) => o.id === obj.armatureId && o.kind === "armature");
    if (arm?.bones) {
      const pose=frame===undefined||opts?.posed?undefined:sampleObject(arm,frame,doc.settings.interp);
      const posed=opts?.posed??arm.bones.map(b=>({...b,rotation:pose?.boneRot[b.id]??b.rotation,offset:pose?.boneOffset?.[b.id]??b.offset}));
      const world=(o:SceneObject)=>{
        if(frame===undefined)return new THREE.Matrix4().fromArray(objectMatrixElements(o,doc))
        const m=new THREE.Matrix4()
        for(const node of [o,...ancestors(o,new Map(doc.objects.map(t=>[t.id,t])))]){
          const sample=sampleObject(node,frame,doc.settings.interp,true)
          m.premultiply(new THREE.Matrix4().fromArray(objectMatrixElements({...node,position:sample.position??node.position,rotation:sample.rotation??node.rotation,scale:sample.scale??node.scale})))
        }
        return m
      }
      const bind=obj.bindMatrix && new THREE.Matrix4().fromArray(obj.bindMatrix);
      mesh=skinMesh(mesh,posed,obj.skin,bind,bind?world(obj).invert().multiply(world(arm)):undefined);
    }
  }
  const resolve = (id: string) => {
    const target = doc.objects.find((o) => o.id === id);
    if (!target || !target.geometryId) return null;
    const local = evaluateMesh(target, doc, { skipBoolean: true, applySkin: true });
    const world = transformMesh(local, objectMatrixElements(target,doc));
    const inv = new THREE.Matrix4().fromArray(objectMatrixElements(obj,doc)).invert();
    return transformMesh(world, inv.elements);
  };
  for (const mod of obj.modifiers) {
    if (opts?.skipBoolean && (mod.type === "boolean" || mod.type==="shrinkwrap")) continue;
    mesh = applyModifier(mod, mesh, resolve);
  }
  if(obj.normalWeight!==undefined)mesh={...mesh,normalWeight:obj.normalWeight};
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
