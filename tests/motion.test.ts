import { test } from "node:test";
import assert from "node:assert/strict";
import { sampleObject } from "../src/modeler/anim";
import { defaultDoc, useLumen } from "../src/modeler/store";
import { evaluateMesh, posedBones } from "../src/modeler/evaluate";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { installBake, moveKeys, sequence, solveIK, mirrorRig, retarget, follow, newClip } from "../src/modeler/motion";
import { simulate } from "../src/modeler/physics";
import type { Bone, BodySettings, SceneObject } from "../src/modeler/types";
function rig(): Bone[] {
  return [
    { id: "a", parentId: null, name: "Upper", head: [0, 0, 0], tail: [0, 1, 0], rotation: [0, 0, 0] },
    { id: "b", parentId: "a", name: "Lower", head: [0, 1, 0], tail: [0, 2, 0], rotation: [0, 0, 0] },
  ];
}
function fixture(type: BodySettings["type"] = "box") {
  const doc = defaultDoc(),
    o = doc.objects.find((x) => x.kind === "mesh")!;
  o.position = [0, 4, 0];
  o.body = { type, mass: 1, velocity: [0, 0, 0], bounce: 0.1 };
  return { doc, o };
}
test("constant interpolation changes at exact keys and custom easing applies per segment", () => {
  const { o } = fixture();
  o.keyframes = [
    { frame: 1, position: [0, 0, 0] },
    { frame: 5, position: [1, 0, 0], ease: [0, 0] },
    { frame: 9, position: [9, 0, 0] },
  ];
  assert.equal(sampleObject(o, 5, "constant").position![0], 1);
  assert.equal(sampleObject(o, 7, "constant").position![0], 2);
});
test("retiming moves whole poses, refuses overwrites and copies independently", () => {
  const { o } = fixture();
  o.keyframes = [
    { frame: 1, position: [0, 0, 0] },
    { frame: 1, boneId: "a", boneRotation: [1, 2, 3] },
  ];
  moveKeys(o, 1, 3, true);
  assert.equal(o.keyframes.length, 4);
  assert.throws(() => moveKeys(o, 1, 3));
  moveKeys(o, 3, 6);
  o.keyframes[2].position![0] = 1;
  assert.equal(o.keyframes[0].position![0], 0);
});
test("overlapping strips blend to a separate action", () => {
  const { doc, o } = fixture();
  o.keyframes = [{ frame: 1, position: [0, 0, 0] }];
  newClip(o, "Second", [{ frame: 1, position: [4, 0, 0] }]);
  const result = sequence(o, doc, [
    { clip: "Timeline", start: 1, length: 60, fade: 0 },
    { clip: "Second", start: 3, length: 58, fade: 4 },
  ]);
  assert.equal(result[4].position![0], 2);
  assert.equal(o.keyframes.length, 1);
});
test("IK converges, respects locked axes and preserves bone lengths", () => {
  const bones = rig();
  assert.ok(solveIK(bones, "b", [1, 1, 0], 2) < 0.001);
  const p = posedBones(bones).get("b")!;
  assert.ok(Math.abs(Math.hypot(...p.tail.map((v, i) => v - p.head[i])) - 1) < 1e-6);
  bones[1].limits = { min: [0, 0, 0], max: [0, 0, 0] };
  solveIK(bones, "b", [1, 0, 1], 1);
  assert.deepEqual(bones[1].rotation, [0, 0, 0]);
});
test("mirroring remaps parents and retargeting matches names", () => {
  const { o } = fixture();
  o.bones = rig();
  mirrorRig(o.bones, "a");
  assert.equal(o.bones[3].parentId, o.bones[2].id);
  o.keyframes = [{ frame: 1, boneId: "b", boneRotation: [1, 0, 0] }];
  const dest = { ...o, bones: rig(), keyframes: [] };
  dest.bones[1].id = "x";
  retarget(o, dest);
  assert.equal(dest.keyframes[0].boneId, "x");
});
test("shape weights animate before modifiers and survive project round trips", () => {
  const { doc, o } = fixture();
  const base = doc.geometries[o.geometryId!].mesh.pos;
  o.shapes = [{ id: "a", name: "Smile", weight: 0, delta: base.map(() => 2) }];
  o.keyframes = [
    { frame: 1, shapes: { a: 0 } },
    { frame: 3, shapes: { a: 1 } },
  ];
  const copy = parseProject(serializeDoc(doc));
  assert.equal(
    evaluateMesh(
      copy.objects.find((x) => x.id === o.id)!,
      copy,
      { frame: 2 },
    ).pos[0],
    base[0] + 1,
  );
});
test("rigid bodies fall and settle, with original keys preserved", () => {
  const { doc, o } = fixture();
  o.keyframes = [{ frame: 1, position: [0, 6, 0] }];
  const result = simulate(doc);
  assert.ok(result[0].keys[10].position![1] < 4);
  const y = result[0].keys.at(-1)!.position![1];
  assert.ok(y > 0.3 && y < 1.5);
  installBake(doc, result);
  assert.equal(o.otherClips![0].keys[0].position![1], 6);
  assert.equal(o.keyframes.length, 60);
});
test("wind moves a sphere and a raised static collider stops it", () => {
  const { doc, o } = fixture("sphere");
  doc.settings.wind = [0.05, 0, 0];
  doc.objects.push({
    ...o,
    id: "ground",
    position: [0, 1, 0],
    scale: [10, 1, 10],
    body: { ...o.body!, type: "static" },
  });
  const p = simulate(doc)[0].keys.at(-1)!.position!;
  assert.ok(p[0] > 0 && p[1] > 1.5);
});
test("cloth pins stay fixed and soft bodies cache local vertices", () => {
  for (const type of ["cloth", "soft"] as const) {
    const { doc, o } = fixture(type);
    if (type === "cloth") o.body!.pins = [0];
    const r = simulate(doc);
    installBake(doc, r);
    const copy = parseProject(serializeDoc(doc)),
      x = copy.objects.find((x) => x.id === o.id)!;
    const p = evaluateMesh(x, copy, { frame: 1 }).pos,
      q = evaluateMesh(x, copy, { frame: 15 }).pos;
    assert.notDeepEqual(p, q);
    if (type === "cloth") assert.deepEqual(p.slice(0, 3), q.slice(0, 3));
  }
});
test("path constraint accounts for animated target transforms and keeps original action", () => {
  const { doc, o } = fixture();
  const target = { ...o, id: "target", position: [5, 0, 0], modifiers: [{ graph: [{ kind: "path" }] }] } as SceneObject;
  follow(o, target, doc, "path");
  assert.equal(o.keyframes[0].position![0], 3);
  assert.equal(o.keyframes.at(-1)!.position![0], 7);
  assert.equal(o.otherClips?.length, 1);
});
test("scrubbing does not mutate transforms, editing leaves preview and undo restores clips", () => {
  const s = useLumen.getState(),
    o = s.doc.objects.find((x) => x.kind === "mesh")!;
  s.setFrame(12);
  assert.equal(useLumen.getState().preview, true);
  s.editDoc((d) =>
    newClip(
      d.objects.find((x) => x.id === o.id)!,
      "Test",
      [],
    ),
  );
  assert.equal(useLumen.getState().preview, false);
  s.undo();
  assert.deepEqual(
    useLumen.getState().doc.objects.find((x) => x.id === o.id),
    o,
  );
});
import { fur, particles, generated } from "../src/modeler/effects";
test("tapered strands use deterministic surface sampling and separate child geometry", () => {
  const { doc, o } = fixture();
  const mesh = doc.geometries[o.geometryId!].mesh;
  const result = fur(mesh, 30, 0.3, 0.01, 8);
  assert.deepEqual(result, fur(mesh, 30, 0.3, 0.01, 8));
  assert.equal(result.faces.length, 120);
  const child = generated(doc, o, "Fur", result);
  assert.equal(child.parentId, o.id);
  assert.notEqual(o.geometryId, child.geometryId);
});
test("particle and fluid bakes are finite, contact the floor and replay as mesh caches", () => {
  const { doc, o } = fixture();
  for (const fluid of [true, false]) {
    const { mesh, frames } = particles(
      { count: 64, radius: 0.07, origin: [0, 1, 0], velocity: [0, 1, 0], seed: 7, fluid },
      doc.settings,
    );
    assert.equal(frames.length, 60);
    assert.equal(frames[0].length, 64 * 18);
    for (const frame of frames) for (let i = 1; i < frame.length; i += 3) assert.ok(frame[i] >= -1e-6 && frame[i] < 10);
    const obj = generated(doc, o, "Burst", mesh, frames);
    assert.deepEqual(evaluateMesh(obj, doc, { frame: 23 }).pos, frames[22]);
  }
});
import { transferSkin } from "../src/modeler/motion";
test("clothing weights use rest triangle barycentric coordinates", () => {
  const { doc, o } = fixture();
  doc.geometries[o.geometryId!].mesh = { pos: [0, 0, 0, 1, 0, 0, 0, 1, 0], faces: [[0, 1, 2]] };
  const garment = { ...o, geometryId: "shirt", id: "shirt" };
  doc.geometries.shirt = { rev: 1, mesh: { pos: [0.25, 0.25, 0.01], faces: [] } };
  o.armatureId = "rig";
  o.skin = ["a", "b", "b"].map((boneId) => [{ boneId, weight: 1 }]);
  transferSkin(doc, o, garment);
  assert.equal(garment.skin![0][0].weight, 0.5);
  assert.equal(garment.armatureId, "rig");
});
