import { Matrix4, Vector3, Euler, Quaternion } from "three";
import { uid, type Bone, type Doc, type Vec3, type SceneObject as Obj, type Keyframe } from "./types";
import { nearestBoneWeights, objectMatrixElements } from "./evaluate";
import { transformMesh } from "./mesh";
import { sampleObject, limitRotation, upsertKey } from "./anim";
import { newClip, solveIK, mirrorRig, follow } from "./motion";
import { ancestors } from "./hierarchy";
export const rigMethods = [
  ["armature", "armature(name) → object handle"],
  ["bone", "bone(rig,name,{head,tail,parent}) → bone name"],
  ["editBone", "editBone(rig,bone,{name,parent,limits,rotation,offset,mirror,remove})"],
  ["bind", "bind(rig,[[mesh,boneOrAutomatic]], {rebind})"],
  ["detach", "detach(mesh) — restores backed-up motion"],
  ["weights", "weights(mesh,vertices,{set,lock,unlock,smooth,normalize})"],
  ["boneKey", "boneKey(rig,bone,frame,ease)"],
  ["pose", "pose(rig,'save'|'load'|'reset',name)"],
  ["ik", "ik(rig,tip,{target,pole,depth,start,end,step})"],
  ["constraint", "constraint(id,target,'aim'|'path'|'copy',step)"],
  ["convertMotion", "convertMotion(rig,[[object,bone]],{restFrame,step,preview})"],
  [
    "clips",
    "clips(id,'create'|'duplicate'|'rename'|'delete'|'clear'|'sample'|'preview',name,{to,start,end,bone,frame,play,loop})",
  ],
];
type Resolve = (x: unknown) => Obj | undefined;
const matrix = (o: Obj, d: Doc) => new Matrix4().fromArray(objectMatrixElements(o, d));
const inv = (m: Matrix4) => {
  if (Math.abs(m.determinant()) < 1e-10) throw Error("Cannot invert zero scale.");
  return m.clone().invert();
};
function vec(a: any): Vec3 {
  if (!Array.isArray(a) || a.length !== 3 || !a.every(Number.isFinite)) throw Error("Use three finite numbers.");
  return [...a] as Vec3;
}
function name(n: any) {
  if (typeof n !== "string" || !n.trim() || n.length > 100) throw Error("Choose a short non-empty name.");
  return n.trim();
}
const translate = (p: Vec3) => new Matrix4().makeTranslation(...p);
export function tracks(o: Obj) {
  return [{ name: o.clipName ?? "Timeline", keys: o.keyframes }, ...(o.otherClips ?? [])];
}
function frame(n: number) {
  if (!Number.isInteger(n) || n < 1 || n > 100000) throw Error("Use frames 1–100000.");
  return n;
}
function samples(start: number, end: number, step = 1) {
  frame(start);
  frame(end);
  frame(step);
  if (start > end || end - start > 2400) throw Error("Choose an ordered range up to 2401 frames.");
  const result = [];
  for (let i = start; i < end; i += step) result.push(i);
  return [...result, end];
}
export function activate(o: Obj, n: string) {
  const clip = o.otherClips?.find((c) => c.name === n);
  if (clip) {
    clip.name = o.clipName ?? "Timeline";
    o.clipName = n;
    [o.keyframes, clip.keys] = [clip.keys, o.keyframes];
  }
}
function findBone(bones: Bone[], id: string) {
  const matches = bones.filter((b) => b.id === id || b.name === id);
  if (matches.length !== 1) throw Error("Missing or ambiguous bone " + id + ". Use a unique name or stable ID.");
  return matches[0];
}
export function rigCommands(doc: Doc, resolve: Resolve, log: string[]) {
  const get = (x: any) => {
    const o = resolve(x);
    if (!o || o.locked) throw Error("Missing or locked object " + x + ". Check its ID.");
    return o;
  };
  const playback: { frame?: number; playing?: boolean; loopAnim?: boolean; preview?: boolean } = {};
  function run(op: string, a: any, b?: any, c: any = {}, d?: any) {
    if (op === "armature") {
      const id = uid("rig");
      doc.objects.push({
        id,
        name: name(a),
        kind: "armature",
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        parentId: null,
        visible: true,
        locked: false,
        smooth: false,
        modifiers: [],
        keyframes: [],
        bones: [],
      });
      return id;
    }
    const o = get(a);
    if (op === "clips") {
      const n = name(c),
        p = d ?? {},
        all = tracks(o),
        clip = all.find((x) => x.name === n);
      if (b === "create") return newClip(o, n, []);
      if (!clip) throw Error("Unknown clip " + n);
      if (b === "duplicate") return newClip(o, name(p.to), clip.keys);
      if (b === "sample") {
        log.push(
          JSON.stringify(sampleObject({ ...o, keyframes: clip.keys }, frame(p.frame), doc.settings.interp)),
        );
        return;
      }
      if (b === "preview") {
        for (const obj of doc.objects) activate(obj, n);
        doc.settings.frameEnd = doc.objects.reduce(
          (end, x) => x.keyframes.reduce((v, k) => Math.max(v, Math.ceil(k.frame)), end),
          doc.settings.frameStart,
        );
        Object.assign(playback, {
          frame: frame(p.frame ?? doc.settings.frameStart),
          preview: true,
          playing: p.play ?? false,
          loopAnim: p.loop ?? true,
        });
        return;
      }
      if (b === "clear") {
        const bone = p.bone ? findBone(o.bones ?? [], p.bone).id : undefined;
        const keep = clip.keys.filter(
          (k) => k.frame < (p.start ?? -Infinity) || k.frame > (p.end ?? Infinity) || (bone && k.boneId !== bone),
        );
        clip.keys.splice(0, clip.keys.length, ...keep);
        return;
      }
      if (b === "rename") {
        const to = name(p.to);
        if (all.some((x) => x.name === to)) throw Error("Duplicate clip name.");
        if (clip === all[0]) o.clipName = to;
        else clip.name = to;
        return;
      }
      if (b === "delete") {
        if (clip === all[0]) {
          if (!all[1]) throw Error("Clear the last clip instead.");
          activate(o, all[1].name);
        }
        o.otherClips = o.otherClips?.filter((x) => x.name !== n);
        return;
      }
      throw Error("Unknown clip action.");
    }
    if (op === "constraint") {
      if (!["aim", "copy", "path"].includes(c)) throw Error("Choose aim, copy or path.");
      follow(o, get(b), doc, c);
      const step = frame(d ?? 1);
      o.keyframes = o.keyframes.filter(
        (k) => k.boneId || k.frame === doc.settings.frameEnd || (k.frame - doc.settings.frameStart) % step === 0,
      );
      return;
    }
    if (op === "detach") {
      if (!o.skin) throw Error("Choose a native bound mesh.");
      Object.assign(o, o.motionBackup);
      delete o.motionBackup;
      delete o.bindMatrix;
      delete o.skin;
      delete o.armatureId;
      delete o.lockedWeights;
      return;
    }
    if (op === "weights") {
      const skin = o.skin,
        bones = get(o.armatureId).bones!;
      if (!skin) throw Error("Bind first.");
      const id = (s: string) => findBone(bones, s).id;
      const locks = new Set(o.lockedWeights);
      if (c.unlock) locks.delete(id(c.unlock));
      const original = skin.slice();
      const neighbors = c.smooth ? skin.map((_, i) => new Set([i])) : undefined;
      if (neighbors)
        for (const face of doc.geometries[o.geometryId!].mesh.faces)
          for (const [j, i] of face.entries()) {
            neighbors[i].add(face[(j + 1) % face.length]);
            neighbors[i].add(face[(j + face.length - 1) % face.length]);
          }
      for (const i of b ?? skin.keys()) {
        if (!Number.isInteger(i) || !skin[i]) throw Error("Invalid vertex " + i);
        const old = original[i],
          fixed = old.filter((w) => locks.has(w.boneId));
        const values = new Map<string, number>();
        const add = (key: string, w: number) => {
          if (!Number.isFinite(w) || w < 0 || w > 1) throw Error("Weight must be between 0 and 1.");
          if (!locks.has(key) && w) values.set(key, (values.get(key) ?? 0) + w);
        };
        if (c.set) {
          for (const [key, w] of Object.entries(c.set)) add(id(key), w as number);
        } else {
          const adjacent = neighbors?.[i] ?? [i];
          for (const j of adjacent) for (const w of original[j]) add(w.boneId, w.weight);
        }
        const ranked = [...values].sort((a, b) => b[1] - a[1]).slice(0, 4 - fixed.length);
        const rest = 1 - fixed.reduce((s, w) => s + w.weight, 0),
          sum = ranked.reduce((s, w) => s + w[1], 0);
        if (rest > 1e-7 && !sum) throw Error("Vertex " + i + " would be unweighted.");
        skin[i] = fixed.concat(
          rest > 1e-7 ? ranked.map(([boneId, w]) => ({ boneId, weight: (w * rest) / sum })) : [],
        );
      }
      if (c.lock) locks.add(id(c.lock));
      o.lockedWeights = [...locks];
      return;
    }
    const bones = o.bones;
    if (!bones || o.kind !== "armature") throw Error("Choose an armature.");
    const bone = (id: string) => findBone(bones, id);
    if (op === "bone") {
      const n = name(b),
        head = vec(c.head),
        tail = vec(c.tail);
      if (bones.length >= 256 || bones.some((x) => x.name === n) || head.every((v, i) => v === tail[i]))
        throw Error("Use a unique nonzero bone (maximum 256).");
      bones.push({
        id: uid("bone"),
        name: n,
        head,
        tail,
        parentId: c.parent ? bone(c.parent).id : null,
        rotation: [0, 0, 0],
      });
      return;
    }
    if (op === "editBone") {
      const x = bone(b);
      if (c.remove) {
        if (
          bones.some((y) => y.parentId === x.id) ||
          doc.objects.some((y) => y.skin?.some((row) => row.some((w) => w.boneId === x.id))) ||
          tracks(o).some((t) => t.keys.some((k) => k.boneId === x.id)) ||
          o.poses?.some((p) => p.rotations[x.id])
        )
          throw Error("Reparent children, reassign weights, remove poses and clear bone tracks before deletion.");
        bones.splice(bones.indexOf(x), 1);
        return;
      }
      if (c.mirror) {
        mirrorRig(bones, x.id);
        if (bones.length > 256) throw Error("Maximum 256 bones.");
      }
      if (c.name) {
        const n = name(c.name);
        if (bones.some((y) => y !== x && y.name === n)) throw Error("Duplicate bone name.");
        x.name = n;
      }
      if (c.parent !== undefined) {
        const parent = c.parent === null ? null : bone(c.parent);
        for (let y = parent; y; y = y.parentId ? bone(y.parentId) : null) if (y === x) throw Error("Bone cycle.");
        x.parentId = parent?.id ?? null;
      }
      if (c.limits) {
        const min = vec(c.limits.min),
          max = vec(c.limits.max);
        if (min.some((x, i) => x > max[i])) throw Error("Invalid limits.");
        x.limits = { min, max };
      }
      if (c.limits === null) delete x.limits;
      x.rotation = limitRotation(vec(c.rotation ?? x.rotation), x.limits);
      if (c.offset) x.offset = vec(c.offset);
      return;
    }
    if (op === "pose") {
      if (b === "save") {
        const n = name(c);
        o.poses = [
          ...(o.poses?.filter((p) => p.name !== n) ?? []),
          {
            name: n,
            offsets: Object.fromEntries(bones.map((x) => [x.id, x.offset ?? [0, 0, 0]])),
            rotations: Object.fromEntries(bones.map((x) => [x.id, x.rotation.slice() as Vec3])),
          },
        ];
        return;
      }
      const p = o.poses?.find((p) => p.name === c);
      if (b !== "reset" && (b !== "load" || !p)) throw Error("Missing pose.");
      for (const x of bones) {
        x.rotation = limitRotation(b === "reset" ? [0, 0, 0] : (p!.rotations[x.id] ?? [0, 0, 0]), x.limits);
        x.offset = b === "reset" ? undefined : p?.offsets?.[x.id];
      }
      return;
    }
    if (op === "boneKey") {
      const x = bone(b);
      frame(c);
      if (
        d !== undefined &&
        !(
          ["linear", "smooth", "constant"].includes(d) ||
          (Array.isArray(d) && d.length === 2 && d.every(Number.isFinite))
        )
      )
        throw Error("Invalid easing.");
      o.keyframes = upsertKey(o.keyframes, {
        frame: c,
        boneId: x.id,
        boneRotation: x.rotation,
        boneOffset: x.offset ?? [0, 0, 0],
        ease: d,
      });
      doc.settings.frameEnd = Math.max(doc.settings.frameEnd, c);
      return;
    }
    if (op === "ik") {
      const tip = bone(b),
        depth = frame(c.depth ?? 2);
      const solve = (list: Bone[]) =>
        solveIK(list, tip.id, vec(c.target), depth, c.pole ? vec(c.pole) : undefined);
      if (!c.start) {
        log.push("IK residual " + solve(bones));
        return;
      }
      const keys = o.keyframes.slice();
      for (const f of samples(c.start, c.end ?? c.start, c.step)) {
        const pose = sampleObject({ ...o, keyframes: keys }, f, doc.settings.interp);
        const list = bones.map((x) => ({
          ...x,
          rotation: pose.boneRot[x.id] ?? x.rotation,
          offset: pose.boneOffset?.[x.id] ?? x.offset,
        }));
        solve(list);
        let id: string | null = tip.id;
        for (let i = 0; i < depth && id; i++) {
          const x: Bone = findBone(list, id);
          o.keyframes = upsertKey(o.keyframes, {
            frame: f,
            boneId: id,
            boneRotation: x.rotation,
            boneOffset: x.offset ?? [0, 0, 0],
            ease: "linear",
          });
          id = x.parentId;
        }
      }
      return;
    }
    if (!Array.isArray(b) || !b.length || !bones.length)
      throw Error("Supply [[object,bone], ...] and a skeleton.");
    const parts = b.map(([ref, key]) => ({ part: get(ref), joint: key === "automatic" ? null : bone(key) }));
    if (new Set(parts.map((x) => x.part)).size !== parts.length) throw Error("Duplicate mesh mapping.");
    const inverse = inv(matrix(o, doc));
    for (const { part, joint } of parts) {
      if (
        !part.geometryId ||
        part.jointBinding ||
        part.modifiers.some((m) => m.enabled) ||
        part.body ||
        part.cache
      )
        throw Error(part.name + ": use a native mesh without live modifiers, physics or imported skin.");
      if (op === "bind") {
        if (part.motionBackup && part.armatureId !== o.id)
          throw Error("Detach first to recover the original clips.");
        if (part.skin && !c.rebind) throw Error(part.name + " already bound. Specify rebind or detach first.");
        const mesh = doc.geometries[part.geometryId].mesh;
        const bind = inverse.clone().multiply(matrix(part, doc));
        inv(bind);
        part.bindMatrix = bind.elements.slice();
        part.armatureId = o.id;
        delete part.lockedWeights;
        part.skin = joint
          ? Array.from({ length: mesh.pos.length / 3 }, () => [{ boneId: joint.id, weight: 1 }])
          : nearestBoneWeights(transformMesh(mesh, part.bindMatrix), bones);
      }
    }
    if (op === "bind") return;
    if (o.keyframes.length || o.otherClips?.some((t) => t.keys.length))
      throw Error("Use an unanimated rig for conversion.");
    if (bones.some((x) => x.limits)) throw Error("Convert before adding limits to avoid clipping source motion.");
    const byId = new Map(doc.objects.map((x) => [x.id, x]));
    const mapping = new Map<string, Obj>();
    const names = new Set<string>();
    const animated = (x: Obj) => tracks(x).some((t) => t.keys.length);
    for (const { part, joint } of parts) {
      if (
        !joint ||
        mapping.has(joint.id) ||
        part.motionBackup ||
        part.armatureId !== o.id ||
        !part.bindMatrix ||
        part.skin?.some((row) => row.length !== 1 || row[0].boneId !== joint.id) ||
        ancestors(part, byId).some(animated) ||
        part.shapes?.length
      )
        throw Error(
          part.name + ": bind each part rigidly to a unique bone, with static ancestors and no shape tracks.",
        );
      mapping.set(joint.id, part);
      for (const t of tracks(part)) if (t.keys.length) names.add(t.name);
    }
    if (c.restClip && !names.has(c.restClip)) throw Error("Missing rest clip. Choose an existing clip name.");
    if (!names.size) throw Error("No source animation.");
    const at = (part: Obj, n: string, f: number) => {
      const keys = tracks(part).find((t) => t.name === n)?.keys ?? [];
      const p = sampleObject({ ...part, keyframes: keys }, f, doc.settings.interp);
      return inverse.clone().multiply(
        matrix(
          {
            ...part,
            position: p.position ?? part.position,
            rotation: p.rotation ?? part.rotation,
            scale: p.scale ?? part.scale,
          },
          doc,
        ),
      );
    };
    const rest = new Map(
      parts.map(({ part }) => [
        part,
        inv(at(part, c.restClip ?? part.clipName ?? "Timeline", frame(c.restFrame ?? 1))),
      ]),
    );
    const converted = Array.from(names, (n) => {
      const times = parts.flatMap(
        ({ part }) =>
          tracks(part)
            .find((t) => t.name === n)
            ?.keys.map((k) => k.frame) ?? [],
      );
      const keys: Keyframe[] = [];
      const range = samples(Math.min(...times), Math.max(...times), c.step);
      if (range.length * bones.length > 120000) throw Error("Use a larger step or shorter clips.");
      for (const f of range) {
        const cache = new Map<string, Matrix4>();
        function world(x: Bone): Matrix4 {
          const hit = cache.get(x.id);
          if (hit) return hit;
          const part = mapping.get(x.id),
            parent = x.parentId ? bone(x.parentId) : null;
          const m = part
            ? at(part, n, f).multiply(rest.get(part)!).multiply(translate(x.head))
            : parent
              ? world(parent)
                  .clone()
                  .multiply(inv(translate(parent.head)))
                  .multiply(translate(x.head))
              : translate(x.head);
          cache.set(x.id, m);
          return m;
        }
        for (const x of bones) {
          const parent = x.parentId ? bone(x.parentId) : null;
          const local = parent ? inv(world(parent)).multiply(world(x)) : world(x);
          const t = new Vector3(),
            q = new Quaternion(),
            s = new Vector3();
          local.decompose(t, q, s);
          if (
            new Matrix4()
              .compose(t, q, new Vector3(1, 1, 1))
              .elements.some((v, i) => !Number.isFinite(v) || Math.abs(v - local.elements[i]) > 1e-5)
          )
            throw Error(n + " / " + x.name + ": animated scale or shear is unsupported.");
          const r = new Euler().setFromQuaternion(q);
          const offset = t.sub(new Vector3(...x.head)).add(new Vector3(...(parent?.head ?? [0, 0, 0])));
          keys.push({
            frame: f,
            boneId: x.id,
            boneRotation: [r.x, r.y, r.z],
            boneOffset: offset.toArray(),
            ease: "linear",
          });
        }
      }
      return { name: n, keys };
    });
    log.push(
      "Conversion checked · " +
        parts.length +
        " rigid parts · " +
        converted.map((t) => t.name + " " + t.keys.length / bones.length + " samples").join(", "),
    );
    if (c.preview) return;
    for (const { part } of parts) {
      const { keyframes, clipName, otherClips, position, rotation, scale } = part;
      part.motionBackup = { keyframes, clipName, otherClips, position, rotation, scale };
      part.bindMatrix = inv(rest.get(part)!).elements.slice();
      part.keyframes = [];
      delete part.clipName;
      delete part.otherClips;
    }
    o.clipName = converted[0].name;
    o.keyframes = converted[0].keys;
    o.otherClips = converted.slice(1);
  }
  return { run, playback };
}
