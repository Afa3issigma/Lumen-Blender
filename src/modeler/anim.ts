import type { Interp, Keyframe, SceneObject, Vec3 } from "./types";

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function ease(t: number, interp: Interp) {
  if (interp === "constant") return 0;
  if (interp === "smooth") return t * t * (3 - 2 * t);
  return t;
}

function sampleChannel<T>(
  keys: { frame: number; value: T }[],
  frame: number,
  interp: Interp,
  mix: (a: T, b: T, t: number) => T,
): T | undefined {
  if (keys.length === 0) return undefined;
  const sorted = keys.slice().sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1].value;
  let i = 0;
  while (i < sorted.length - 1 && sorted[i + 1].frame < frame) i++;
  const a = sorted[i];
  const b = sorted[i + 1];
  const span = b.frame - a.frame || 1;
  const t = ease((frame - a.frame) / span, interp);
  if (interp === "constant") return a.value;
  return mix(a.value, b.value, t);
}

export type Pose = { position?: Vec3; rotation?: Vec3; scale?: Vec3; boneRot: Record<string, Vec3> };

export function sampleObject(obj: SceneObject, frame: number, interp: Interp): Pose {
  const objKeys = obj.keyframes.filter((k) => !k.boneId);
  const position = sampleChannel(
    objKeys.filter((k) => k.position).map((k) => ({ frame: k.frame, value: k.position! })),
    frame,
    interp,
    lerp3,
  );
  const rotation = sampleChannel(
    objKeys.filter((k) => k.rotation).map((k) => ({ frame: k.frame, value: k.rotation! })),
    frame,
    interp,
    lerp3,
  );
  const scale = sampleChannel(
    objKeys.filter((k) => k.scale).map((k) => ({ frame: k.frame, value: k.scale! })),
    frame,
    interp,
    lerp3,
  );
  const boneRot: Record<string, Vec3> = {};
  const boneIds = new Set(obj.keyframes.filter((k) => k.boneId && k.boneRotation).map((k) => k.boneId!));
  for (const id of boneIds) {
    const sampled = sampleChannel(
      obj.keyframes.filter((k) => k.boneId === id && k.boneRotation).map((k) => ({ frame: k.frame, value: k.boneRotation! })),
      frame,
      interp,
      lerp3,
    );
    if (sampled) boneRot[id] = sampled;
  }
  return { position, rotation, scale, boneRot };
}

export function upsertKey(keys: Keyframe[], next: Keyframe): Keyframe[] {
  const idx = keys.findIndex((k) => k.frame === next.frame && (k.boneId ?? "") === (next.boneId ?? ""));
  if (idx < 0) return [...keys, next].sort((a, b) => a.frame - b.frame);
  const merged = { ...keys[idx], ...next };
  const copy = keys.slice();
  copy[idx] = merged;
  return copy;
}
