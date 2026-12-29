import { test } from "node:test";
import assert from "node:assert/strict";
import {
  captureAsset,
  insertAsset,
  defaults,
  frameDoc,
  mergeMaterials,
  installLevels,
  renderRange,
  duplicateMaterials,
} from "../src/modeler/studioCore";
import { defaultDoc } from "../src/modeler/store";
import { createSphere } from "../src/modeler/primitives";
import { serializeDoc, parseProject } from "../src/modeler/io";
import { simplify } from "../src/modeler/simplify";
import { validateMesh } from "../src/modeler/mesh";
test("animation range is inclusive and rejects unsupported render jobs", () => {
  assert.deepEqual(renderRange(defaults, 2, 4), [2, 3, 4]);
  for (const args of [
    [3, 2],
    [0, 4],
    [1, 601],
    [2, 2.5],
  ])
    assert.throws(() => renderRange(defaults, args[0], args[1]));
  assert.throws(() => renderRange({ ...defaults, width: 8192, height: 8192 }, 1, 1));
  assert.throws(() => renderRange({ ...defaults, path: true }, 1, 2));
});
test("camera motion, rig poses and render options survive project save without changing edit transforms", () => {
  const doc = defaultDoc(),
    cam = doc.objects.find((x) => x.kind === "camera")!;
  doc.settings.studio = { ...defaults, orthographic: true, camera: cam.id, angle: 85, shutter: 4 };
  cam.keyframes = [
    { frame: 1, position: [0, 0, 0] },
    { frame: 3, position: [1, 2, 3] },
  ];
  cam.bones = [{ id: "a", name: "Test", head: [0, 0, 0], tail: [0, 1, 0], parentId: null, rotation: [0, 0, 0] }];
  cam.keyframes.push({ frame: 1, boneId: "a", boneRotation: [1, 0, 0] });
  const copy = parseProject(serializeDoc(doc));
  const frame = frameDoc(copy, 2),
    sample = frame.objects.find((x) => x.id === cam.id)!;
  assert.deepEqual(sample.position, [0.5, 1, 1.5]);
  assert.deepEqual(sample.bones![0].rotation, [1, 0, 0]);
  assert.deepEqual(copy, doc);
  assert.deepEqual(frame.settings.studio, doc.settings.studio);
});
test("local assets insert at cursor, linked copies share within a document and standalone copies are independent", () => {
  const doc = defaultDoc(),
    cube = doc.objects[0];
  doc.cursor = [2, 1, 0];
  const a = captureAsset(doc, cube, "Workshop", "hardware");
  const rows = [true, true, false].map((linked) => {
    const id = insertAsset(doc, a, linked);
    return doc.objects.find((x) => x.id === id)!;
  });
  assert.equal(rows[0].geometryId, rows[1].geometryId);
  assert.equal(rows[0].materialId, rows[1].materialId);
  assert.notEqual(rows[0].geometryId, rows[2].geometryId);
  assert.deepEqual(rows[0].position, doc.cursor);
  const g = doc.geometries[rows[0].geometryId!];
  g.mesh.pos[0] = 72;
  assert.notEqual(a.geometry.mesh.pos[0], 72);
  assert.notEqual(doc.geometries[rows[2].geometryId!].mesh.pos[0], 72);
});
test("duplicate material cleanup rewires users and preserves texture differences", () => {
  const doc = defaultDoc(),
    base = doc.materials[0];
  doc.materials.push(
    { ...structuredClone(base), id: "copy", name: "Alt" },
    { ...base, id: "other", normalUrl: "different" },
  );
  doc.objects[0].materialId = "copy";
  assert.equal(duplicateMaterials(doc).size, 1);
  mergeMaterials(doc);
  assert.equal(doc.materials.length, 2);
  assert.equal(doc.objects[0].materialId, base.id);
});
test("worker reducer produces progressively smaller hidden copies with valid UV corners", async () => {
  const doc = defaultDoc(),
    o = doc.objects[0],
    m = createSphere(1, 32, 16);
  m.uvs = m.faces.map((f) => f.map((i) => [m.pos[i * 3], m.pos[i * 3 + 1]]));
  const before = structuredClone(m);
  const levels = await simplify(m, [0.5, 0.25, 0.125]);
  assert.equal(levels.length, 3);
  for (const [i, l] of levels.entries()) {
    assert.ok(!validateMesh(l));
    assert.equal(l.faces.length, l.uvs!.length);
    assert.ok(l.faces.length < (i ? levels[i - 1].faces.length : 1024));
    l.faces.forEach((f, j) => f.forEach((v, k) => assert.deepEqual(l.uvs![j][k], l.pos.slice(3 * v, 3 * v + 2))));
  }
  installLevels(doc, o, levels);
  assert.ok(doc.objects.slice(-3).every((x) => !x.visible && x.geometryId !== o.geometryId));
  assert.deepEqual(m, before);
});
