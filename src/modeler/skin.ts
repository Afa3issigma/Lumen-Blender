import * as THREE from "three";
import { limitRotation,sampleObject } from "./anim";
import { ancestors } from "./hierarchy";
import type { Doc, JointBinding, SceneObject, Vec3 } from "./types";
import { uid } from "./types";
import type { PolyMesh } from "./mesh";

export function validateBinding(binding: JointBinding, count: number, objects: Map<string, SceneObject>) {
  const { joints, inverses, indices, weights } = binding;
  if (
    !joints.length ||
    joints.length > 65535 ||
    joints.some((id) => !objects.has(id)) ||
    inverses.length !== joints.length ||
    inverses.some((m) => m.length !== 16 || !m.every(Number.isFinite))
  )
    throw Error("Skin has missing joints or invalid inverse bind matrices.");
  if (indices.length !== count * 4 || weights.length !== indices.length)
    throw Error("Vertex count changed. Remove the skin before editing topology.");
  for (let i = 0; i < indices.length; i += 4) {
    let sum = 0;
    for (let j = i; j < i + 4; j++) {
      if (
        !Number.isInteger(indices[j]) ||
        indices[j] < 0 ||
        indices[j] >= joints.length ||
        !Number.isFinite(weights[j]) ||
        weights[j] < 0
      )
        throw Error("Invalid joint index or skin weight.");
      sum += weights[j];
    }
    if (Math.abs(sum - 1) > 0.001) throw Error("Skin weights must sum to one per vertex.");
  }
}

export function readBinding(mesh: THREE.SkinnedMesh, ids: Map<THREE.Object3D, string>): JointBinding {
  const g = mesh.geometry;
  if (g.getAttribute("joints_1") || g.getAttribute("weights_1"))
    throw Error("More than four weights per vertex are unsupported.");
  const index = g.getAttribute("skinIndex"),
    weight = g.getAttribute("skinWeight");
  if (index?.itemSize !== 4 || weight?.itemSize !== 4 || index.count !== weight.count)
    throw Error("Incomplete skin attributes.");
  const binding: JointBinding = {
    joints: mesh.skeleton.bones.map((b) => {
      const id = ids.get(b);
      if (!id) throw Error("A skeleton joint is outside the scene.");
      return id;
    }),
    inverses: mesh.skeleton.boneInverses.map((m) => m.clone().multiply(mesh.bindMatrix).toArray()),
    indices: [],
    weights: [],
  };
  for (let i = 0; i < index.count; i++) {
    for (let j = 0; j < 4; j++) {
      binding.indices.push(index.getComponent(i, j));
      binding.weights.push(weight.getComponent(i, j));
    }
  }
  return binding;
}

// glTF uses world-space joint matrices. Return positions in mesh-local coordinates.
export function deformBinding(mesh: PolyMesh, obj: SceneObject, doc: Doc, frame?: number) {
  const binding = obj.jointBinding!;
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const cache = new Map<string, THREE.Matrix4>();
  const world = (node: SceneObject): THREE.Matrix4 => {
    const hit = cache.get(node.id);
    if (hit) return hit;
    const sample = frame === undefined ? undefined : sampleObject(node, frame, doc.settings.interp);
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...(sample?.position ?? node.position)),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...(sample?.rotation ?? node.rotation))),
      new THREE.Vector3(...(sample?.scale ?? node.scale)),
    );
    const parent = node.parentId && byId.get(node.parentId);
    if (parent) m.premultiply(world(parent));
    cache.set(node.id, m);
    return m;
  };
  const inverse = world(obj).clone().invert();
  const matrices = binding.joints.map((id, i) =>
    inverse
      .clone()
      .multiply(world(byId.get(id)!))
      .multiply(new THREE.Matrix4().fromArray(binding.inverses[i])),
  );
  const base = new THREE.Vector3(),
    temp = new THREE.Vector3(),
    result = new THREE.Vector3();
  for (let i = 0; i < mesh.pos.length / 3; i++) {
    base.fromArray(mesh.pos, 3 * i);
    result.set(0, 0, 0);
    for (let j = i * 4; j < i * 4 + 4; j++) {
      const weight = binding.weights[j];
      if (weight) result.addScaledVector(temp.copy(base).applyMatrix4(matrices[binding.indices[j]]), weight);
    }
    result.toArray(mesh.pos, i * 3);
  }
}

// Lumen armatures deform in mesh-local space. Generate a joint tree per bound mesh.
export function exportDocument(doc: Doc, selected?: string[]): Doc {
  const objects = [...doc.objects];
  const shared=new Map<string,string[]>();
  for (const obj of doc.objects) {
    if (!obj.visible || !obj.skin || !obj.armatureId || (selected && !selected.includes(obj.id))) continue;
    const arm = doc.objects.find((o) => o.id === obj.armatureId);
    if (!arm?.bones?.length) throw Error("The bound armature is missing.");
    const bones = arm.bones;
    const existing=obj.bindMatrix?shared.get(arm.id):undefined;
    const joints = existing??bones.map(() => uid("joint"));
    if(obj.bindMatrix)shared.set(arm.id,joints);
    const indices = new Map(bones.map((bone,i)=>[bone.id,i]));
    const binding: JointBinding = { joints, indices: [], weights: [], inverses: [] };
    for (const influences of obj.skin) {
      if (influences.length > 4) throw Error("Export supports four influences per vertex.");
      for (let k = 0; k < 4; k++) {
        const w = influences[k];
        binding.indices.push(w ? (indices.get(w.boneId) ?? -1) : 0);
        binding.weights.push(w?.weight ?? 0);
      }
    }
    bones.forEach((b, i) => {
      const boneKeys=(keys:SceneObject["keyframes"])=>keys.filter(k=>k.boneId===b.id&&k.boneRotation)
        .map(k=>({frame:k.frame,position:position.map((x,j)=>x+(k.boneOffset?.[j]??0)) as Vec3,rotation:limitRotation(k.boneRotation!,b.limits),ease:k.ease}));
      const parent = bones.findIndex((p) => p.id === b.parentId);
      const position: Vec3 = parent < 0 ? b.head : (b.head.map((n, j) => n - bones[parent].head[j]) as Vec3);
      const inverse=new THREE.Matrix4().makeTranslation(-b.head[0], -b.head[1], -b.head[2]);
      if(obj.bindMatrix)inverse.multiply(new THREE.Matrix4().fromArray(obj.bindMatrix));
      binding.inverses.push(inverse.toArray());
      if(existing)return;
      objects.push({
        id: joints[i],
        name: b.name,
        kind: "empty",
        parentId: joints[parent] ?? (obj.bindMatrix?arm.id:obj.id),
        position:position.map((n,j)=>n+(b.offset?.[j]??0)) as Vec3,
        rotation: b.rotation,
        scale: [1, 1, 1],
        visible: true,
        locked: false,
        modifiers: [],
        smooth: false,
        clipName:arm.clipName,
        keyframes: boneKeys(arm.keyframes),
        otherClips:arm.otherClips?.map(c=>({name:c.name,keys:boneKeys(c.keys)})),
      });
    });
    objects[objects.indexOf(obj)] = { ...obj, ...(obj.bindMatrix && !obj.parentId && !obj.keyframes.length && !doc.objects.some(p=>p.parentId===obj.id) ? {position:[0,0,0] as Vec3,rotation:[0,0,0] as Vec3,scale:[1,1,1] as Vec3}:{}), skin: null, armatureId: null, jointBinding: binding };
  }
  return { ...doc, objects };
}

export function skinnedNode(
  geo: THREE.BufferGeometry,
  material: THREE.Material | THREE.Material[],
  binding: JointBinding,
  vertices: number[],
  byId: Map<string, SceneObject>,
  nodes: Map<string, THREE.Object3D>,
) {
  const indices = new Uint16Array(vertices.length * 4),
    weights = new Float32Array(vertices.length * 4);
  vertices.forEach((v, i) => {
    for (let k = 0; k < 4; k++) {
      indices[4 * i + k] = binding.indices[4 * v + k];
      weights[4 * i + k] = binding.weights[4 * v + k];
    }
  });
  geo.setAttribute("skinIndex", new THREE.BufferAttribute(indices, 4));
  geo.setAttribute("skinWeight", new THREE.BufferAttribute(weights, 4));
  const bones = binding.joints.map((id) => {
    const joint = byId.get(id)!;
    for (const p of ancestors(joint, byId)) if (!nodes.has(p.id)) nodes.set(p.id, new THREE.Group());
    if (joint.kind === "mesh") throw Error("A mesh used directly as a joint cannot be exported.");
    if (!(nodes.get(id) instanceof THREE.Bone)) nodes.set(id, new THREE.Bone());
    return nodes.get(id) as THREE.Bone;
  });
  const node = new THREE.SkinnedMesh(geo, material);
  node.bind(
    new THREE.Skeleton(
      bones,
      binding.inverses.map((m) => new THREE.Matrix4().fromArray(m)),
    ),
    new THREE.Matrix4(),
  );
  return node;
}

export function influences(obj: SceneObject, vertex: number) {
  const b = obj.jointBinding;
  if (!b) return obj.skin?.[vertex] ?? [];
  return b.indices
    .slice(vertex * 4, vertex * 4 + 4)
    .map((index, i) => ({ boneId: b.joints[index], weight: b.weights[vertex * 4 + i] }))
    .filter((w) => w.weight > 0);
}

export function assignWeight(obj: SceneObject, joints: string[], vertices: number[], boneId: string, weight: number) {
  if (
    obj.locked ||
    !vertices.length ||
    !joints.includes(boneId) ||
    !Number.isFinite(weight) ||
    weight < 0 ||
    weight > 1
  )
    throw Error("Select editable vertices, a joint and a weight between 0 and 1.");
  if(obj.lockedWeights?.length)throw Error("Unlock the mesh influences in Automate before painting weights.")
  const b = obj.jointBinding;
  for (const v of vertices) {
    const count = b ? b.indices.length / 4 : (obj.skin?.length ?? 0);
    if (!Number.isInteger(v) || v < 0 || v >= count) throw Error("Rebind the mesh before editing its weights.");
    const other = influences(obj, v).filter((w) => w.boneId !== boneId && w.weight > 0);
    if (weight < 1 && !other.length && joints.length === 2) {
      other.push({boneId:joints[0]===boneId?joints[1]:joints[0],weight:1});
    }
    if (weight < 1 && !other.length) throw Error("Assign a second joint first so it can receive the remaining weight.");
    if (weight > 0 && weight < 1 && other.length >= 4)
      throw Error("Remove an influence first. A vertex can use four joints.");
    const sum = other.reduce((n, w) => n + w.weight, 0);
    const next = weight === 1 ? [] : other.map((w) => ({ ...w, weight: (w.weight * (1 - weight)) / sum }));
    if (weight > 0) next.push({ boneId, weight });
    if (b) {
      for (let i = 0; i < 4; i++) {
        b.indices[4 * v + i] = next[i] ? b.joints.indexOf(next[i].boneId) : 0;
        b.weights[4 * v + i] = next[i]?.weight ?? 0;
      }
    } else obj.skin![v] = next;
  }
}
