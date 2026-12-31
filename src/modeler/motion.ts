import * as T from "three";
import { limitRotation, sampleObject } from "./anim";
import { posedBones } from "./evaluate";
import { uid, type Bone, type SceneObject, type Vec3, type Keyframe, type Doc } from "./types";
export function newClip(o: SceneObject, name: string, keys: Keyframe[]) {
  name = name.trim();
  if (!name || name === (o.clipName ?? "Timeline") || o.otherClips?.some((c) => c.name === name))
    throw Error("Choose a unique clip name.");
  (o.otherClips ??= []).push({ name: o.clipName ?? "Timeline", keys: o.keyframes });
  o.clipName = name;
  o.keyframes = structuredClone(keys);
}
export function moveKeys(o: SceneObject, from: number, to: number, copy = false) {
  if (from === to) return;
  if (o.keyframes.some((k) => k.frame === to)) throw Error("Destination frame already has keys.");
  const group = o.keyframes.filter((k) => k.frame === from);
  if (!group.length) throw Error("Select a keyed frame.");
  if (!copy) o.keyframes = o.keyframes.filter((k) => k.frame !== from);
  o.keyframes.push(...structuredClone(group).map((k) => ({ ...k, frame: to })));
  o.keyframes.sort((a, b) => a.frame - b.frame);
}
export function solveIK(bones: Bone[], id: string, target: Vec3, depth: number, pole?: Vec3) {
  if (pole) return solvePole(bones, id, target, depth, pole);
  const goal = new T.Vector3(...target);
  let error = Infinity;
  for (let pass = 0; pass < 36; pass++) {
    let b = bones.find((b) => b.id === id);
    if (!b) throw Error("Select a bone.");
    for (let i = 0; b && i < depth; i++) {
      const poses = posedBones(bones),
        joint = poses.get(b.id)!;
      const origin = new T.Vector3(...joint.head);
      const u = new T.Vector3(...poses.get(id)!.tail).sub(origin),
        v = goal.clone().sub(origin);
      if (u.lengthSq() > 1e-12 && v.lengthSq() > 1e-12) {
        const delta = new T.Quaternion().setFromUnitVectors(u.normalize(), v.normalize());
        const parent = b.parentId ? poses.get(b.parentId) : undefined;
        const local = (parent?.orientation.clone().invert() ?? new T.Quaternion())
          .multiply(delta)
          .multiply(joint.orientation);
        const r = new T.Euler().setFromQuaternion(local);
        b.rotation = limitRotation([r.x, r.y, r.z], b.limits);
      }
      const next: string | null = b.parentId;
      b = bones.find((x) => x.id === next);
    }
    error = new T.Vector3(...posedBones(bones).get(id)!.tail).distanceTo(goal);
    if (error < 1e-4) break;
  }
  return error;
}
export function retarget(source: SceneObject, dest: SceneObject) {
  const bones = new Map(source.bones?.map((b) => [b.id, b.name]));
  const keys: Keyframe[] = [];
  for (const k of source.keyframes) {
    if (!k.boneId || !k.boneRotation) continue;
    const b = dest.bones?.find((b) => b.name === bones.get(k.boneId!));
    if (b) keys.push({ ...k, boneId: b.id, boneRotation: limitRotation(k.boneRotation, b.limits) });
  }
  if (!keys.length) throw Error("No matching animated bone names.");
  newClip(dest, source.name + " motion", keys);
}
export function mirrorRig(bones: Bone[], root: string) {
  const copied = new Map<string, string>();
  const original = bones.slice();
  function branch(id: string) {
    const b = original.find((x) => x.id === id)!;
    const name = b.name + ".mirror";
    if (bones.some((x) => x.name === name)) throw Error("Mirror name already exists.");
    const flip = ([x, y, z]: Vec3): Vec3 => [-x, y, z];
    const parentId = b.parentId ? (copied.get(b.parentId) ?? b.parentId) : null;
    if (b.parentId && !copied.has(b.parentId) && Math.abs(b.head[0]) > 1e-5)
      throw Error("Mirror from a joint on the X centerline.");
    const copy: Bone = {
      id: uid("bone"),
      name,
      parentId,
      head: flip(b.head),
      tail: flip(b.tail),
      rotation: [b.rotation[0], -b.rotation[1], -b.rotation[2]],
    };
    bones.push(copy);
    copied.set(id, copy.id);
    for (const child of original.filter((x) => x.parentId === id)) branch(child.id);
  }
  branch(root);
}
export function applyPose(o: SceneObject, frame: number, doc: Doc) {
  const p = sampleObject(o, frame, doc.settings.interp);
  for (const c of ["position", "rotation", "scale"] as const) if (p[c]) o[c] = [...p[c]!];
  for (const b of o.bones ?? []) if (p.boneRot[b.id]) {b.rotation = [...p.boneRot[b.id]]; b.offset=p.boneOffset?.[b.id]}
  for (const x of o.shapes ?? []) x.weight = p.shapes[x.id] ?? x.weight;
}
export type Strip = { clip: string; start: number; length: number; fade: number };
export function sequence(o: SceneObject, doc: Doc, strips: Strip[]) {
  const clips = [{ name: o.clipName ?? "Timeline", keys: o.keyframes }, ...(o.otherClips ?? [])];
  const { frameStart, frameEnd, interp } = doc.settings;
  if (!strips.length || frameEnd - frameStart > 2400 || strips.length > 32)
    throw Error("Use 1–32 strips and at most 2401 frames.");
  const tracks = strips.map((s) => {
    const c = clips.find((c) => c.name === s.clip);
    if (!c?.keys.length || s.start > frameEnd || s.length < 1) throw Error("Check strip timing and clips.");
    const times = c.keys.map((k) => k.frame);
    return { ...s, source: { ...o, keyframes: c.keys }, lo: Math.min(...times), hi: Math.max(...times) };
  });
  const keys: Keyframe[] = [];
  for (let frame = frameStart; frame <= frameEnd; frame++) {
    const state = structuredClone({
      position: o.position,
      rotation: o.rotation,
      scale: o.scale,
      bones: o.bones,
      shapes: o.shapes?.map((x) => ({ id: x.id, weight: x.weight })),
    });
    const mix = (a: Vec3, b: Vec3, t: number) => a.map((v, i) => v + (b[i] - v) * t) as Vec3;
    for (const s of tracks) {
      if (frame < s.start || frame >= s.start + s.length) continue;
      const f = frame - s.start,
        t = s.fade ? Math.min(1, f / s.fade) : 1;
      const p = sampleObject(s.source, s.lo + ((s.hi - s.lo) * f) / Math.max(1, s.length - 1), interp);
      for (const c of ["position", "rotation", "scale"] as const) if (p[c]) state[c] = mix(state[c], p[c]!, t);
      for (const b of state.bones ?? []) if (p.boneRot[b.id]) b.rotation = mix(b.rotation, p.boneRot[b.id], t);
      for (const x of state.shapes ?? []) x.weight += ((p.shapes[x.id] ?? x.weight) - x.weight) * t;
    }
    keys.push({
      frame,
      position: state.position,
      rotation: state.rotation,
      scale: state.scale,
      shapes: Object.fromEntries(state.shapes?.map((x) => [x.id, x.weight]) ?? []),
      ease: "linear",
    });
    for (const b of state.bones ?? []) keys.push({ frame, boneId: b.id, boneRotation: b.rotation, ease: "linear" });
  }
  return keys;
}

import type { Result } from "./physics";
export function installBake(doc: Doc, results: Result[]) {
  let name = "Simulation",
    i = 2;
  while (doc.objects.some((o) => o.clipName === name || o.otherClips?.some((c) => c.name === name)))
    name = "Simulation " + i++;
  for (const r of results) {
    const o = doc.objects.find((o) => o.id === r.id)!;
    if (r.frames) {
      o.cache = {
        frames: r.frames,
        start: doc.settings.frameStart,
        rev: doc.geometries[o.geometryId!].rev,
        clip: o.clipName ?? "Timeline",
      };
    } else newClip(o, name, r.keys);
  }
}
import { initialPath } from "./creation";
import { objectMatrixElements } from "./evaluate";
export function follow(o: SceneObject, target: SceneObject, doc: Doc, mode: "aim" | "copy" | "path") {
  if (o.parentId || target.parentId || o === target) throw Error("Use two different unparented objects.");
  const { frameStart, frameEnd, interp } = doc.settings;
  if (frameEnd - frameStart > 2400) throw Error("Use up to 2401 frames.");
  const node = target.modifiers.flatMap((m) => m.graph ?? []).find((n) => n.kind === "path");
  if (!node && mode === "path") throw Error("Choose a target with a Bézier path geometry node.");
  const points = node?.points ?? initialPath;
  const curve = new T.CubicBezierCurve3(
    ...(points.map((v) => new T.Vector3(...v)) as [T.Vector3, T.Vector3, T.Vector3, T.Vector3]),
  );
  const keys: Keyframe[] = o.keyframes.filter((k) => k.boneId);
  for (let f = frameStart; f <= frameEnd; f++) {
    const t = sampleObject(target, f, interp),
      p = sampleObject(o, f, interp);
    const point = new T.Vector3(...(t.position ?? target.position));
    const k: Keyframe = {
      frame: f,
      position: p.position ?? o.position,
      rotation: p.rotation ?? o.rotation,
      scale: p.scale ?? o.scale,
      ease: "linear",
      shapes: p.shapes,
    };
    if (mode === "aim") {
      const e = new T.Euler().setFromRotationMatrix(
        new T.Matrix4().lookAt(new T.Vector3(...k.position!), point, new T.Vector3(0, 1, 0)),
      );
      k.rotation = [e.x, e.y, e.z];
    } else if (mode === "copy") k.position = point.toArray();
    else
      k.position = curve
        .getPointAt((f - frameStart) / Math.max(1, frameEnd - frameStart))
        .applyMatrix4(
          new T.Matrix4().fromArray(
            objectMatrixElements({
              ...target,
              position: point.toArray(),
              rotation: t.rotation ?? target.rotation,
              scale: t.scale ?? target.scale,
            }),
          ),
        )
        .toArray();
    keys.push(k);
  }
  newClip(o, mode + " · " + target.name, keys);
}

import { MeshBVH } from "three-mesh-bvh";
import { triangulateMesh } from "./mesh";
import { influences } from "./skin";
// Interpolate the closest rest triangle, keeping the four strongest influences.
export function transferSkin(doc: Doc, source: SceneObject, garment: SceneObject) {
  if (
    !source.geometryId ||
    !garment.geometryId ||
    (!source.skin && !source.jointBinding) ||
    garment.jointBinding ||
    garment.skin ||
    garment.cache
  )
    throw Error("Use an unbound garment without a simulation cache.");
  if (
    !new T.Matrix4()
      .fromArray(objectMatrixElements(source, doc))
      .equals(new T.Matrix4().fromArray(objectMatrixElements(garment, doc)))
  )
    throw Error("Align the rest origins, rotations and scales of both meshes first.");
  const mesh = doc.geometries[source.geometryId].mesh,
    target = doc.geometries[garment.geometryId].mesh;
  const geo = new T.BufferGeometry();
  geo.setAttribute("position", new T.Float32BufferAttribute(mesh.pos, 3));
  geo.setIndex(triangulateMesh(mesh).faces.flat());
  if (!geo.index?.count) throw Error("The source has no faces.");
  const tree = new MeshBVH(geo),
    tri = new T.Triangle(),
    p = new T.Vector3();
  const weights = Array.from({ length: target.pos.length / 3 }, (_, i) => {
    const hit = tree.closestPointToPoint(p.fromArray(target.pos, i * 3));
    if (!hit) throw Error("No closest triangle.");
    const indices = [0, 1, 2].map((j) => geo.index!.getX(hit.faceIndex * 3 + j));
    tri.setFromAttributeAndIndices(geo.attributes.position, ...(indices as [number, number, number]));
    const bary = tri.getBarycoord(hit.point, new T.Vector3());
    if (!bary) throw Error("Degenerate triangle on source mesh.");
    const ratios = new Map<string, number>();
    indices.forEach((index, j) => {
      for (const w of influences(source, index))
        ratios.set(w.boneId, (ratios.get(w.boneId) ?? 0) + bary.getComponent(j) * w.weight);
    });
    const top = [...ratios]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4);
    const sum = top.reduce((n, [, v]) => n + v, 0);
    if (!sum) throw Error("Source surface has unweighted vertices.");
    return top.map(([boneId, v]) => ({ boneId, weight: v / sum }));
  });
  geo.dispose();
  if (source.jointBinding) {
    const binding = structuredClone(source.jointBinding);
    binding.indices = [];
    binding.weights = [];
    for (const list of weights)
      for (let j = 0; j < 4; j++) {
        binding.indices.push(list[j] ? binding.joints.indexOf(list[j].boneId) : 0);
        binding.weights.push(list[j]?.weight ?? 0);
      }
    garment.jointBinding = binding;
  } else {
    garment.skin = weights;
    garment.armatureId = source.armatureId;
  }
}

// Solve the elbow circle in rig space, then convert each swing to parent space.
function solvePole(bones: Bone[], id: string, target: Vec3, depth: number, pole: Vec3) {
  const tip = bones.find((b) => b.id === id),
    root = bones.find((b) => b.id === tip?.parentId);
  if (!root || !tip || depth !== 2) throw Error("Select a tip bone with a parent for two-bone IK.");
  const poses = posedBones(bones),
    start = new T.Vector3(...poses.get(root.id)!.head);
  const goal = new T.Vector3(...target),
    axis = goal.clone().sub(start);
  const length = (b: Bone) => new T.Vector3(...b.tail).distanceTo(new T.Vector3(...b.head));
  const a = length(root),
    b = length(tip);
  if (Math.min(a, b, axis.length()) < 1e-7) throw Error("Use nonzero bone lengths and a target away from the root.");
  const d = T.MathUtils.clamp(axis.length(), Math.abs(a - b), a + b);
  axis.normalize();
  const bend = new T.Vector3(...pole).sub(start).projectOnPlane(axis);
  if (bend.lengthSq() < 1e-12) throw Error("Move the pole off the target axis.");
  const x = (a * a - b * b + d * d) / (2 * d);
  const elbow = start
    .clone()
    .addScaledVector(axis, x)
    .addScaledVector(bend.normalize(), Math.sqrt(Math.max(0, a * a - x * x)));
  function aim(bone: Bone, to: T.Vector3) {
    const all = posedBones(bones),
      pose = all.get(bone.id)!,
      head = new T.Vector3(...pose.head);
    const toward = to.clone().sub(head);
    if (toward.lengthSq() < 1e-14) return;
    const swing = new T.Quaternion().setFromUnitVectors(
      new T.Vector3(...pose.tail).sub(head).normalize(),
      toward.normalize(),
    );
    const parent = bone.parentId ? all.get(bone.parentId)?.orientation : new T.Quaternion();
    const e = new T.Euler().setFromQuaternion(parent!.clone().invert().multiply(swing).multiply(pose.orientation));
    bone.rotation = limitRotation([e.x, e.y, e.z], bone.limits);
  }
  aim(root, elbow);
  aim(tip, start.clone().addScaledVector(axis, d));
  return new T.Vector3(...posedBones(bones).get(id)!.tail).distanceTo(goal);
}
