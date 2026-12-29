import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { defaultDoc, useLumen, startTrial, finishTrial } from "../src/modeler/store";
import { recipes, generate, addGenerated, type Kind } from "../src/modeler/generator";
import { auditSurface } from "../src/modeler/audit";
import { align, resizeAxis, orbitShot, bounds } from "../src/modeler/precision";
import { flipFaces, validateMesh, joinMeshes, boxUnwrap } from "../src/modeler/mesh";
import { createCube, createPlane } from "../src/modeler/primitives";
import { serializeDoc, parseProject } from "../src/modeler/io";
import { evaluateMesh } from "../src/modeler/evaluate";
import { execute } from "../src/modeler/sandbox";
import { applyCommands } from "../src/modeler/automate";

for (const kind of Object.keys(recipes) as Kind[])
  test("Generator · " + kind + " survives a project round trip", () => {
    const doc = defaultDoc(),
      id = addGenerated(doc, kind);
    const copy = parseProject(serializeDoc(doc));
    const mesh = evaluateMesh(
      copy.objects.find((o) => o.id === id)!,
      copy,
    );
    assert.deepEqual(mesh, generate({ kind, ...recipes[kind] }));
    assert.equal(validateMesh(mesh), null);
    assert.ok(mesh.faces.length > 10);
    assert.equal(mesh.uvs?.length, mesh.faces.length);
    const different = generate({ kind, ...recipes[kind], seed: 63 });
    assert.notDeepEqual(mesh.pos, different.pos);
  });
test("Inspector tracks disconnected inward shells and UV winding", () => {
  const m = boxUnwrap(createCube());
  const reversed = flipFaces(m, [1, 2]);
  assert.deepEqual(auditSurface(reversed).inward.sort(), [1, 2]);
  assert.deepEqual(flipFaces(reversed, auditSurface(reversed).inward).uvs, m.uvs);
  const two = joinMeshes([m, flipFaces(m, null)]);
  const found = auditSurface(two);
  assert.equal(found.inward.length, 6);
  assert.equal(found.coincident.length, 6);
  assert.equal(auditSurface(createPlane(2, 2, 1)).inward.length, 0);
  assert.equal(auditSurface(createPlane(2, 2, 1)).open, 4);
});
test("Blueprint uses world bounds and the inverse parent transform", () => {
  const doc = defaultDoc(),
    o = doc.objects[0],
    parent = doc.objects[1];
  parent.rotation = [0, 0, Math.PI / 2];
  parent.scale = [2, 3, 4];
  o.parentId = parent.id;
  resizeAxis(doc, o, 0, 7, false);
  assert.ok(Math.abs(bounds(doc, o).size[0] - 7) < 1e-6);
  align(doc, o, 1, -1, undefined, 0.3);
  assert.ok(Math.abs(bounds(doc, o).box.min.y - 0.3) < 1e-6);
  o.locked = true;
  assert.throws(() => align(doc, o, 2, 0));
});
test("Playground isolates temporary changes and keeps a single undo snapshot", () => {
  const s = useLumen.getState();
  s.newScene();
  const before = structuredClone(useLumen.getState().doc);
  startTrial();
  s.addPrimitive("sphere");
  s.addLight("spot");
  finishTrial(false);
  assert.deepEqual(useLumen.getState().doc, before);
  startTrial();
  s.addLight("area");
  s.addPrimitive("cone");
  finishTrial(true);
  assert.equal(useLumen.getState().past.length, 1);
  s.undo();
  assert.deepEqual(useLumen.getState().doc, before);
});
test("Studio turntable preserves distance and points at an off-origin pivot", () => {
  const cam = new PerspectiveCamera();
  cam.position.set(1, 3, 5);
  orbitShot(cam, [1, 1, 1], 0.25);
  assert.ok(cam.position.distanceTo(new Vector3(5, 3, 1)) < 1e-6);
  assert.ok(cam.getWorldDirection(new Vector3()).distanceTo(new Vector3(-4, -2, 0).normalize()) < 1e-6);
});
test("Automate creates a colored keyed generator and rejects invalid recipes atomically", async () => {
  const source = defaultDoc();
  const commands = await execute({
    objects: [],
    code: 'lumen.generate("terrain","Hill",{count:9});lumen.color("$last","#abcdef");lumen.keyframe("$last",1);lumen.move("$last",[0,2,0]);lumen.keyframe("$last",80);',
  });
  const { doc } = applyCommands(source, commands);
  const obj = doc.objects.at(-1)!;
  assert.equal(obj.name, "Hill");
  assert.equal(obj.keyframes.length, 2);
  assert.equal(doc.settings.frameEnd, 80);
  assert.equal(doc.materials.at(-1)!.color, "#abcdef");
  assert.equal(evaluateMesh(obj, doc).faces.length, 81);
  assert.throws(() => applyCommands(source, [["generate", "terrain", "Bad", { count: 1e10 }]]));
  assert.equal(source.settings.frameEnd, 60);
});
