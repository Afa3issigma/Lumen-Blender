import { channelMode, interpolateSource, type Channel } from "./tracks";
import type { Interp, Keyframe, SceneObject, Vec3 } from "./types";

function lerp(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function lerp3(a: Vec3, b: Vec3, t: number): Vec3 {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}
function ease(t: number, interp: NonNullable<Keyframe["ease"]>) {
  if (Array.isArray(interp)) return 3 * t * (1 - t) * ((1 - t) * interp[0] + t * interp[1]) + t * t * t;
  if (interp === "constant") return 0;
  if (interp === "smooth") return t * t * (3 - 2 * t);
  return t;
}

function sampleChannel<T>(
  keys: { frame: number; value: T; ease?: Keyframe["ease"] }[],
  frame: number,
  interp: Interp,
  mix: (a: T, b: T, t: number) => T,
): T | undefined {
  if (keys.length === 0) return undefined;
  const sorted = keys.slice().sort((a, b) => a.frame - b.frame);
  if (frame <= sorted[0].frame) return sorted[0].value;
  if (frame >= sorted[sorted.length - 1].frame) return sorted[sorted.length - 1].value;
  let i = 0;
  while (i < sorted.length - 1 && sorted[i + 1].frame <= frame) i++;
  const a = sorted[i];
  const b = sorted[i + 1];
  const span = b.frame - a.frame || 1;
  const t = ease((frame - a.frame) / span, a.ease ?? interp);

  return mix(a.value, b.value, t);
}

export type Pose = {
  shapes: Record<string, number>;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  boneOffset?: Record<string,Vec3>;
  boneRot: Record<string, Vec3>;
};

export function sampleObject(obj: SceneObject, frame: number, interp: Interp, transformOnly = false): Pose {
  const objKeys = obj.keyframes.filter((k) => !k.boneId);
  function transform(ch: Channel) {
    let a: Keyframe | undefined, b: Keyframe | undefined;
    for (const key of objKeys) {
      if (!key[ch]) continue;
      if (key.frame <= frame && (!a || key.frame > a.frame)) a = key;
      if (key.frame > frame && (!b || key.frame < b.frame)) b = key;
    }
    if (!a) return b?.[ch];
    if (!b || frame === a.frame) return a[ch];
    const mode = channelMode(a, ch, interp);
    const t = (frame - a.frame) / (b.frame - a.frame);
    return interpolateSource(a, b, ch, mode === "cubic" ? t : ease(t, mode));
  }
  const position = transform("position"),
    rotation = transform("rotation"),
    scale = transform("scale");
  const boneRot: Record<string, Vec3> = {};
  if (transformOnly) return { position, rotation, scale, boneRot, shapes: {} };
  const boneOffset:Record<string,Vec3>={};
  const boneIds = new Set(obj.keyframes.filter((k) => k.boneId && k.boneRotation).map((k) => k.boneId!));
  for (const id of boneIds) {
    const sampled = sampleChannel(
      obj.keyframes
        .filter((k) => k.boneId === id && k.boneRotation)
        .map((k) => ({ frame: k.frame, ease: k.ease, value: k.boneRotation! })),
      frame,
      interp,
      lerp3,
    );
    const offset=sampleChannel(obj.keyframes.filter(k=>k.boneId===id&&k.boneOffset).map(k=>({frame:k.frame,ease:k.ease,value:k.boneOffset!})),frame,interp,lerp3);
    if(offset)boneOffset[id]=offset;
    if (sampled) boneRot[id] = sampled;
  }
  const shapes: Record<string, number> = {};
  for (const shape of obj.shapes ?? []) {
    const v = sampleChannel(
      objKeys
        .filter((k) => k.shapes?.[shape.id] != null)
        .map((k) => ({ frame: k.frame, ease: k.ease, value: k.shapes![shape.id] })),
      frame,
      interp,
      lerp,
    );
    if (v !== undefined) shapes[shape.id] = v;
  }
  for (const b of obj.bones ?? []) if (boneRot[b.id]) boneRot[b.id] = limitRotation(boneRot[b.id], b.limits);
  return { position, rotation, scale, boneRot, boneOffset, shapes };
}

export function upsertKey(keys: Keyframe[], next: Keyframe): Keyframe[] {
  const idx = keys.findIndex((k) => k.frame === next.frame && (k.boneId ?? "") === (next.boneId ?? ""));
  if (idx < 0) return [...keys, next].sort((a, b) => a.frame - b.frame);
  const merged = { ...keys[idx], ...next };
  const copy = keys.slice();
  copy[idx] = merged;
  return copy;
}

export function limitRotation(rotation: Vec3, limits?: import("./types").Bone["limits"]): Vec3 {
  return limits ? (rotation.map((n, i) => Math.min(limits.max[i], Math.max(limits.min[i], n))) as Vec3) : [...rotation];
}

// glTF offers one interpolation mode per track. Sample mixed modes and custom curves
// at the project frame rate, leaving uniformly stepped or linear tracks sparse.
export function exportChannel(keys: Keyframe[], channel: "position" | "rotation" | "scale", fallback: Interp) {
  const segments = keys.slice(0, -1);
  if (segments.every((k) => channelMode(k, channel, fallback) === "constant")) return { keys, step: true };
  if (segments.every((k) => channelMode(k, channel, fallback) === "linear")) return { keys, step: false };
  if (keys.at(-1)!.frame - keys[0].frame > 100000) throw Error("Shorten the animation before baking eased tracks.");
  const sampled: Keyframe[] = [];
  for (let i = 0; i < segments.length; i++) {
    const a = keys[i],
      b = keys[i + 1];
    sampled.push(a);
    for (let f = Math.floor(a.frame) + 1; f < b.frame; f++) {
      // A fractional imported key may already occupy this float32 time.
      if (Math.fround(f - 1) === Math.fround(a.frame - 1) || Math.fround(f - 1) === Math.fround(b.frame - 1)) continue;
      const mode = channelMode(a, channel, fallback);
      const t = ease((f - a.frame) / (b.frame - a.frame), mode === "cubic" ? "linear" : mode);
      sampled.push({ frame: f, [channel]: interpolateSource(a, b, channel, t) });
    }
  }
  sampled.push(keys[keys.length - 1]);
  return { keys: sampled, step: false };
}
