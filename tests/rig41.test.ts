import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execute } from "../src/modeler/sandbox";
import { defaultDoc, useLumen } from "../src/modeler/store";
import { scriptObjects, applyCommands } from "../src/modeler/automate";
import { evaluateMesh, posedBones, objectMatrixElements } from "../src/modeler/evaluate";
import { frameDoc } from "../src/modeler/studioCore";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { exportDocument } from "../src/modeler/skin";
import { transformMesh } from "../src/modeler/mesh";
import type { Doc } from "../src/modeler/types";
async function run(code: string, d = defaultDoc()) {
  return applyCommands(d, await execute({ objects: scriptObjects(d), code }));
}
const base = `
const r=lumen.armature("Rig")
const a=lumen.bone(r,"Root",{head:[0,0,0],tail:[0,1,0]})
const b=lumen.bone(r,"Tip",{head:[0,1,0],tail:[0,2,0],parent:a})
const x=lumen.primitive("cube","Part",[1,1,0])
lumen.rotate(x,[.4,.2,0]);lumen.scale(x,[2,1,1])
lumen.bind(r,[[x,b],["@Cube",a]])
`;
const part = (d: Doc, name = "Part") => d.objects.find((o) => o.name === name)!;
function world(d: Doc, name: string, f?: number) {
  const doc = f ? frameDoc(d, f) : d,
    o = part(doc, name);
  return transformMesh(evaluateMesh(o, doc, { frame: f }), objectMatrixElements(o, doc)).pos;
}
const diff = (a: number[], b: number[]) => Math.max(...a.map((n, i) => Math.abs(n - b[i])));
test("Shared bones, rest matrices, posing, IK baking and undo", async () => {
  const { doc } = await run(base);
  const x = part(doc);
  assert.ok(diff(evaluateMesh(x, doc).pos, doc.geometries[x.geometryId!].mesh.pos) < 1e-9);
  const posed = applyCommands(doc, [["editBone", "@Rig", "Tip", { rotation: [0.3, 0, 0] }]]).doc;
  assert.ok(diff(world(doc, "Part"), world(posed, "Part")) > 0.01);
  assert.ok(diff(world(doc, "Cube"), world(posed, "Cube")) < 1e-9);
  const reset = applyCommands(posed, [["pose", "@Rig", "reset"]]).doc;
  assert.ok(diff(world(doc, "Part"), world(reset, "Part")) < 1e-9);
  const baked = applyCommands(doc, [
    ["ik", "@Rig", "Tip", { target: [1, 1, 0], pole: [0, 0, 1], start: 1, end: 7, step: 2 }],
  ]).doc;
  const reopened = parseProject(serializeDoc(baked));
  const bones = part(frameDoc(reopened, 3), "Rig").bones!;
  assert.ok(diff(posedBones(bones).get(bones[1].id)!.tail, [1, 1, 0]) < 1e-6);
  const out = exportDocument(reopened);
  assert.deepEqual(part(out).jointBinding!.joints, part(out, "Cube").jointBinding!.joints);
  const s = useLumen.getState();
  s.loadDoc(doc);
  s.beginChange();
  useLumen.setState({ doc: baked });
  s.undo();
  assert.equal(part(useLumen.getState().doc, "Rig").keyframes.length, 0);
  s.redo();
  assert.equal(part(useLumen.getState().doc, "Rig").keyframes.length, 8);
});
test("Batch mapping preserves both clips and allows source recovery", async () => {
  const { doc } = await run(
    base +
      `
 lumen.keyframe(x,1);lumen.rotate(x,[.7,.3,0]);lumen.keyframe(x,9)
 lumen.clip(x,"Turn");lumen.keyframe(x,1);lumen.move(x,[2,1,0]);lumen.keyframe(x,5)
 `,
  );
  const source = applyCommands(doc, [["detach", "@Part"]]).doc;
  const converted = applyCommands(doc, [["convertMotion", "@Rig", [["@Part", "Tip"]], { restFrame: 1 }]]).doc;
  for (const n of ["Turn", "Timeline"]) {
    const choose = (d: Doc, id: string) => applyCommands(d, [["clips", id, "preview", n]]).doc;
    for (const frame of [1, 3, 5])
      assert.ok(
        diff(world(choose(source, "@Part"), "Part", frame), world(choose(converted, "@Rig"), "Part", frame)) <
          1e-6,
      );
  }
  const detached = applyCommands(converted, [["detach", "@Part"]]).doc;
  assert.deepEqual(part(detached).keyframes, part(doc).keyframes);
});
test("Errors reject whole transaction and compatible rig copies keep weights", async () => {
  const { doc } = await run(base);
  const backup = serializeDoc(doc);
  for (const cmd of [
    ["weights", "@Part", [0], { set: { Tip: -1 } }],
    ["editBone", "@Rig", "Root", { parent: "Tip" }],
    ["boneKey", "@Rig", "Missing", 1],
    ["mergeMeshes", ["@Part", "@Cube"]],
    ["editBone", "@Rig", "Tip", { remove: true }],
  ]) {
    assert.throws(() => applyCommands(doc, [["rename", "@Rig", "Rig"], cmd]));
    assert.equal(serializeDoc(doc), backup);
  }
  const r = applyCommands(doc, [["mergeMeshes", ["@Part", "@Cube"], "@Part", { mode: "rigged" }]]);
  assert.equal(
    r.doc.objects.find((x) => x.id === r.mergedId)?.skin?.length,
    part(doc).skin!.length + part(doc, "Cube").skin!.length,
  );
  await assert.rejects(run('lumen.primitive("cube","Cube");lumen.move("@Cube",[1,1,1])'), /Expected one/);
});
test("Blends, locks, vertex groups, diagnostics and shared surfaces survive reload", async () => {
  const { doc, log } = await run(
    base +
      `
 lumen.weights(x,[0],{set:{Tip:.3,Root:.7},lock:"Tip"})
 lumen.weights(x,[0],{smooth:true})
 lumen.geometry(x,"group",{name:"cuff",vertices:[0,1]})
 lumen.geometry(x,"unwrap")
 lumen.surface(x,"Enamel",{color:"#aa3300"})
 lumen.surface("@Cube","Enamel")
 lumen.surface("@Cube","Brass",{metalness:.9},[0])
 lumen.diagnose(false)
 `,
  );
  const saved = parseProject(serializeDoc(doc)),
    x = part(saved);
  assert.equal(x.skin![0].find((w) => w.boneId === part(saved, "Rig").bones![1].id)!.weight, 0.3);
  assert.deepEqual(x.vertexGroups?.cuff, [0, 1]);
  assert.equal(x.materialId, part(saved, "Cube").materialId);
  assert.ok(part(saved, "Cube").faceMaterials![0]);
  assert.match(log[0], /preflight/);
});
test("Vehicle script produces steering and spoiler motion", async () => {
  const r = await run(readFileSync("examples/vehicle.js", "utf8"));
  assert.equal(r.playback.playing, true);
  assert.equal(part(r.doc, "Spoiler").keyframes.length, 2);
  assert.ok(part(r.doc, "Wheel 1 0.65").keyframes[12].rotation![1] > 0.3);
});
test("Apply transforms, relocate an animated origin and merge a static frame copy", async () => {
  const { doc } = await run(
    'lumen.keyframe("@Cube",1);lumen.rotate("@Cube",[0,.6,0]);lumen.keyframe("@Cube",9);lumen.primitive("cube","Second",[2,0,0])',
  );
  for (const args of [[["@Cube"]], [["@Cube"], [1, 0, 0]]]) {
    const changed = applyCommands(doc, [["applyTransforms", ...args]]).doc;
    for (const f of [1, 5, 9]) assert.ok(diff(world(doc, "Cube", f), world(changed, "Cube", f)) < 1e-8);
  }
  const r = applyCommands(doc, [["mergeMeshes", ["@Cube", "@Second"], "@Cube", { mode: "static", frame: 5 }]]);
  assert.equal(part(r.doc, "Cube").keyframes.length, 2);
  assert.equal(r.doc.objects.find((x) => x.id === r.mergedId)?.keyframes.length, 0);
});
test("Automatic weights preserve parented mesh placement, blend and normalize", async () => {
  const { doc } = await run(
    base +
      `
 const p=lumen.primitive("cube","Origin",[1,0,2])
 lumen.rotate(p,[.3,.9,0])
 const y=lumen.primitive("cube","Child",[1,.1,0])
 lumen.parent(y,p,false)
 lumen.bind(r,[[y,"automatic"]])
 `,
  );
  const child = part(doc, "Child");
  assert.ok(diff(evaluateMesh(child, doc).pos, doc.geometries[child.geometryId!].mesh.pos) < 1e-9);
  assert.ok(child.skin!.every((row) => row.length === 2 && Math.abs(row[0].weight + row[1].weight - 1) < 1e-8));
});
test("Procedural material bakes a reusable PNG without changing its source", async () => {
  const { doc } = await run(
    'lumen.surface("@Cube","Tiles",{pattern:{type:"checker",scale:3}});lumen.bakePattern("@Cube")',
  );
  const saved = parseProject(serializeDoc(doc));
  assert.match(
    saved.materials.find((x) => x.id === part(saved, "Cube").materialId)!.mapUrl!,
    /^data:image\/png;base64,iVBOR/,
  );
  assert.equal(saved.materials.find((x) => x.name === "Tiles")!.useNodes, true);
});
