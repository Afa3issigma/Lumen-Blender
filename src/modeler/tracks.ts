import * as T from "three";
import type { Doc, Interp, Keyframe, Vec3 } from "./types";
export type Channel = "position" | "rotation" | "scale";
export type SourceSample = {
  mode: "linear" | "constant" | "cubic";
  quaternion?: number[];
  incoming?: number[];
  outgoing?: number[];
};

export function readSample(
  k: Keyframe,
  ch: Channel,
  track: { values: ArrayLike<number>; getInterpolation?: () => number | undefined },
  offset: number,
  cubic: boolean,
  fps: number,
) {
  const width = ch === "rotation" ? 4 : 3;
  const read = (at: number) => Array.from({ length: width }, (_, i) => track.values[at + i]);
  const sample: SourceSample = {
    mode: cubic ? "cubic" : track.getInterpolation?.() === T.InterpolateDiscrete ? "constant" : "linear",
  };
  if (cubic) {
    sample.incoming = read(offset - width).map((v) => v / fps);
    sample.outgoing = read(offset + width).map((v) => v / fps);
  }
  const value = read(offset);
  if (ch === "rotation") {
    sample.quaternion = value;
    const e = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(value).normalize());
    k.rotation = [e.x, e.y, e.z];
  } else k[ch] = value as Vec3;
  (k.source ??= {})[ch] = sample;
}

export function rotationValue(k: Keyframe) {
  const q = new T.Quaternion().setFromEuler(new T.Euler(...k.rotation!));
  const raw = k.source?.rotation?.quaternion;
  if (raw) {
    const original = new T.Quaternion().fromArray(raw).normalize();
    if (q.dot(original) < 0) q.set(-q.x, -q.y, -q.z, -q.w);
    if (q.dot(original) > 1 - 1e-13) return original;
  }
  return q;
}

export function channelMode(k: Keyframe, ch: Channel, fallback: Interp) {
  return k.ease ?? k.source?.[ch]?.mode ?? fallback;
}
export function interpolateSource(a: Keyframe, b: Keyframe, ch: Channel, t: number): Vec3 {
  const start = a.source?.[ch],
    end = b.source?.[ch];
  if (start?.mode === "cubic" && !a.ease && start.outgoing && end?.incoming) {
    const x = ch === "rotation" ? rotationValue(a).toArray() : a[ch]!;
    const y = ch === "rotation" ? rotationValue(b).toArray() : b[ch]!;
    const span = b.frame - a.frame;
    const v = x.map(
      (value, i) =>
        value * (1 + 2 * t) * (1 - t) ** 2 +
        y[i] * t * t * (3 - 2 * t) +
        span * t * (1 - t) * ((1 - t) * start.outgoing![i] - t * end.incoming![i]),
    );
    if (ch !== "rotation") return v as Vec3;
    const e = new T.Euler().setFromQuaternion(new T.Quaternion().fromArray(v).normalize());
    return [e.x, e.y, e.z];
  }
  if (ch === "rotation" && start) {
    const e = new T.Euler().setFromQuaternion(rotationValue(a).slerp(rotationValue(b), t));
    return [e.x, e.y, e.z];
  }
  return a[ch]!.map((x, i) => x + (b[ch]![i] - x) * t) as Vec3;
}

// glTF tangents are per second. Keep them per frame while editing the timeline.
export function cubicTrack(keys: Keyframe[], ch: Channel, name: string, fps: number) {
  const values = keys.flatMap((k) => {
    const sample = k.source![ch]!;
    return [
      ...sample.incoming!.map((n) => n * fps),
      ...(ch === "rotation" ? rotationValue(k).toArray() : k[ch]!),
      ...sample.outgoing!.map((n) => n * fps),
    ];
  });
  const Track = ch === "rotation" ? T.QuaternionKeyframeTrack : T.VectorKeyframeTrack;
  const track = new Track(
    name,
    keys.map((k) => (k.frame - 1) / fps),
    values,
  );
  // GLTFExporter recognizes this per-track marker from GLTFLoader.
  Object.assign(track, {
    createInterpolant: Object.assign(
      function () {
        throw Error("Export-only cubic track.");
      },
      { isInterpolantFactoryMethodGLTFCubicSpline: true },
    ),
  });
  return track;
}

export function changeRate(doc: Doc, fps: number) {
  if (!Number.isInteger(fps) || fps < 1 || fps > 240) throw Error("Choose 1–240 fps.");
  const ratio = fps / doc.settings.fps;
  if (ratio === 1) return;
  if (doc.objects.some((o) => o.cache)) throw Error("Clear simulation caches before changing frame rate.");
  const convert = (frame: number) => 1 + (frame - 1) * ratio;
  for (const o of doc.objects)
    for (const keys of [o.keyframes, ...(o.otherClips ?? []).map((c) => c.keys)])
      for (const key of keys) {
        key.frame = convert(key.frame);
        for (const sample of Object.values(key.source ?? {})) {
          if (sample.incoming) sample.incoming = sample.incoming.map((v) => v / ratio);
          if (sample.outgoing) sample.outgoing = sample.outgoing.map((v) => v / ratio);
        }
      }
  const s = doc.settings;
  s.frameStart = Math.round(convert(s.frameStart));
  s.frameEnd = Math.max(s.frameStart + 1, Math.ceil(convert(s.frameEnd) - 1e-9));
  s.fps = fps;
}
