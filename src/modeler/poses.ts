import { Euler, Quaternion } from "three";
import { limitRotation } from "./anim";
import type { SceneObject, Vec3 } from "./types";

type Pose = NonNullable<SceneObject["poses"]>[number];

function namedBones(o: SceneObject) {
  const bones = o.bones ?? [];
  const byName = new Map(bones.map((b) => [b.name, b]));
  if (!bones.length || byName.size !== bones.length || byName.has(""))
    throw Error("Use unique bone names to share poses.");
  return byName;
}

export function exportPoses(o: SceneObject) {
  const bones = namedBones(o);
  if (!o.poses?.length) throw Error("Save a pose first.");
  return JSON.stringify({
    format: "lumen-poses",
    version: 1,
    poses: o.poses.map((p) => ({
      name: p.name,
      rotations: Array.from(bones, ([name, b]) => [name, p.rotations[b.id]]).filter(([, v]) => v),
    })),
  });
}

export function importPoses(o: SceneObject, text: string) {
  const data = JSON.parse(text);
  if (data?.format !== "lumen-poses" || data.version !== 1 || !Array.isArray(data.poses) || !data.poses.length)
    throw Error("Choose a Lumen pose library.");
  const bones = namedBones(o),
    names = new Set(o.poses?.map((p) => p.name));
  const additions: Pose[] = [];
  for (const p of data.poses) {
    if (typeof p?.name !== "string" || !p.name.trim() || !Array.isArray(p.rotations) || !p.rotations.length)
      throw Error("Invalid pose entry.");
    const rotations = new Map<string, Vec3>();
    for (const entry of p.rotations) {
      if (!Array.isArray(entry) || entry.length !== 2) throw Error("Invalid bone entry.");
      const [name, r] = entry,
        b = bones.get(name);
      if (!b) throw Error("Rig is missing bone " + name);
      if (rotations.has(b.id) || !Array.isArray(r) || r.length !== 3 || !r.every(Number.isFinite))
        throw Error("Invalid rotation for " + name);
      rotations.set(b.id, r as Vec3);
    }
    let name = p.name;
    for (let i = 2; names.has(name); i++) name = p.name + " " + i;
    names.add(name);
    additions.push({ name, rotations: Object.fromEntries(rotations) });
  }
  o.poses = [...(o.poses ?? []), ...additions];
}

export function applyPose(o: SceneObject, pose: Pose, amount: number) {
  for (const bone of o.bones ?? []) {
    const target = pose.rotations[bone.id];
    if (!target) continue;
    let result = target;
    if (amount < 1) {
      const quat = (r: Vec3) => new Quaternion().setFromEuler(new Euler(...r));
      const e = new Euler().setFromQuaternion(quat(bone.rotation).slerp(quat(target), amount));
      result = [e.x, e.y, e.z];
    }
    bone.rotation = limitRotation(result, bone.limits);
  }
}
