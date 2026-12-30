import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Vector3, Matrix4 } from "three";
import { auditSurface } from "../src/modeler/audit";
import { defaultDoc, useLumen } from "../src/modeler/store";
import { buildExportRoot, serializeDoc, parseProject } from "../src/modeler/io";
import { createCube, createSphere, createPlane } from "../src/modeler/primitives";
import { edgeList, boxUnwrap, mirrorMesh, proportionalWeights, validateMesh } from "../src/modeler/mesh";
import { bevelEdges, initialBevel } from "../src/modeler/edgeBevel";
import { loft, geometryGraph, initialPath } from "../src/modeler/creation";
import { retopologize } from "../src/modeler/retopo";
import { projectDecal } from "../src/modeler/projectDecal";
import { applyCommands } from "../src/modeler/automate";
import { execute } from "../src/modeler/sandbox";
import { objectMatrixElements, evaluateMesh } from "../src/modeler/evaluate";
import { reparent, setOrigin } from "../src/modeler/arrangement";
import { assignFaces } from "../src/modeler/finishes";
import { indexedGeometry } from "../src/modeler/interchange";
const clean = { open: 0, inward: [], degenerate: [], coincident: [] };
test("Three-edge corners close and preserve UV counts", () => {
  const m = boxUnwrap(createCube());
  for (const edges of [edgeList(m).filter((e) => e.includes(0)), edgeList(m)])
    for (const segments of [1, 3, 8]) {
      const result = bevelEdges(m, edges, { ...initialBevel, segments });
      assert.deepEqual(auditSurface(result), clean);
      indexedGeometry(result, false).dispose();
    }
});
test("Loft interpolates end sections, bulges and keeps UVs", () => {
  const m = createCube();
  m.faces = m.faces.slice(0, 2);
  const result = loft(boxUnwrap(m), edgeList(m), 0, 4, 0.25);
  assert.equal(result.faces.length, 18);
  assert.equal(result.uvs?.length, 18);
  assert.equal(Math.max(...result.pos), 1.25);
  assert.deepEqual(auditSurface(result), clean);
});
test("Retopology rebuilds a separate closed quad mesh near the requested count", () => {
  const m = createCube(),
    r = retopologize(m, 1500);
  assert.ok(r.faces.every((f) => f.length === 4));
  assert.ok(Math.abs(r.faces.length - 1500) < 200);
  assert.deepEqual(auditSurface(r), clean);
  assert.deepEqual(m, createCube());
  assert.throws(() => retopologize(createPlane(), 1000));
});
test("Decal spans curved faces with valid UV coordinates", () => {
  const m = createSphere(),
    r = projectDecal(m, 185, 0.65, 0.7, 30);
  assert.equal(validateMesh(r), null);
  assert.ok(r.faces.length > 3);
  assert.ok(r.uvs!.flat(2).every((a) => a > -0.0001 && a < 1.0001));
  assert.ok(new Set(r.pos.map((v) => v.toFixed(3))).size > 10);
});
test("Finish script preserves assignments in project and exported groups", async () => {
  const code = readFileSync(new URL("../examples/assembly.js", import.meta.url), "utf8");
  const r = applyCommands(defaultDoc(), await execute({ code, objects: [] }));
  const d = parseProject(serializeDoc(r.doc));
  assert.ok(r.pivot && r.download);
  const root = buildExportRoot(d),
    o = root.getObjectByName("Enclosure") as import("three").Mesh;
  assert.equal(o.parent?.name, "Housing");
  assert.ok(Array.isArray(o.material));
  assert.equal(o.material.length, 2);
  assert.equal(o.material[1].clearcoatRoughness, 0.16);
  assert.deepEqual(
    o.geometry.groups.map((g) => g.materialIndex),
    [1, 0, 1, 0],
  );
  assert.equal(
    o.geometry.groups.reduce((n, g) => n + g.count, 0),
    36,
  );
});
test("Parent space, origin offset, cycle and local mode", () => {
  const d = defaultDoc(),
    o = d.objects.find((o) => o.geometryId!)!,
    p = d.objects.find((x) => x !== o)!;
  const point = () =>
    new Vector3()
      .fromArray(d.geometries[o.geometryId!].mesh.pos)
      .applyMatrix4(new Matrix4().fromArray(objectMatrixElements(o, d)));
  const old = point();
  p.position = [4, -1, 2];
  p.rotation = [0.2, 0.1, 0];
  reparent(d, o, p.id, true);
  assert.ok(old.distanceTo(point()) < 1e-6);
  setOrigin(d, o, [3, 2, 1]);
  assert.ok(old.distanceTo(point()) < 1e-6);
  assert.throws(() => reparent(d, p, o.id));
  const local = o.position.slice();
  reparent(d, o, null, false);
  assert.deepEqual(o.position, local);
});
test("Script stack reorders, toggles, removes and applies", () => {
  const s = defaultDoc(),
    id = s.objects.find((o) => o.geometryId)!.id;
  const commands = [
    ["modifier", id, "add", "array", { count: 2 }],
    ["modifier", id, "add", "mirror"],
    ["modifier", id, "set", 1, { enabled: false }],
    ["modifier", id, "move", 1, 0],
  ];
  const { doc } = applyCommands(s, commands);
  const o = doc.objects.find((o) => o.id === id)!;
  assert.equal(o.modifiers[0].type, "mirror");
  assert.equal(evaluateMesh(o, doc).faces.length, 12);
  const baked = applyCommands(doc, [
    ["modifier", id, "remove", 0],
    ["modifier", id, "apply", 0],
  ]).doc;
  assert.equal(baked.geometries[o.geometryId!].mesh.faces.length, 12);
  assert.throws(() => applyCommands(s, [["modifier", id, "add", "array", { count: 1e8 }]]));
});
test("Boolean operations respect transforms and reject invalid targets", () => {
  const s = defaultDoc(),
    id = s.objects.find((o) => o.geometryId)!.id;
  for (const op of ["difference", "intersection", "union"]) {
    const { doc } = applyCommands(s, [
      ["primitive", "cube", "Tool", [0.8, 0.4, 0.3]],
      ["boolean", id, "@Tool", op],
    ]);
    const m = evaluateMesh(
      doc.objects.find((o) => o.id === id)!,
      doc,
    );
    assert.ok(m.faces.length);
    assert.equal(validateMesh(m), null);
    const x = m.pos.filter((_, i) => i % 3 === 0);
    assert.ok(Math.abs(Math.max(...x) - (op === "union" ? 1.8 : 1)) < 1e-5);
  }
  assert.throws(() => applyCommands(s, [["boolean", id, id, "difference"]]), /different mesh/);
});
test("Face finishes are protected across edit and undo", () => {
  const s = useLumen.getState(),
    doc = defaultDoc(),
    o = doc.objects.find((x) => x.geometryId)!;
  s.patchUi({ doc, activeId: o.id, past: [], future: [] });
  s.editDoc((d) => {
    const other = { ...d.materials[0], id: "blue" };
    d.materials.push(other);
    assignFaces(
      d,
      d.objects.find((x) => x.id === o.id)!,
      [0],
      "blue",
    );
  }, "Assign");
  s.applySubdiv();
  assert.match(useLumen.getState().status, /face finishes/);
  s.undo();
  assert.deepEqual(useLumen.getState().doc, doc);
});
test("Four falloffs and welded mirror centre", () => {
  const m = createPlane(2, 2, 2);
  const values = ["constant", "smooth", "linear", "sharp"].map((k) => proportionalWeights(m, [0], 3, k).get(1));
  assert.equal(new Set(values).size, 4);
  const half = createPlane(1, 2, 1);
  half.pos = half.pos.map((v, i) => (i % 3 ? v : v + 0.5));
  assert.equal(mirrorMesh(half, 0).pos.length, 18);
});
import { captureAsset, insertAsset, mergeMaterials } from "../src/modeler/studioCore";
import { snapVertices } from "../src/modeler/snapVertices";
test("Face materials survive library insertion and deduplication", () => {
  const d = defaultDoc(),
    o = d.objects[0];
  d.materials.push({ ...d.materials[0], id: "detail", color: "#441177" });
  assignFaces(d, o, [2], "detail");
  const asset = captureAsset(d, o, "Painted", "");
  const id = insertAsset(d, asset, false);
  const copy = d.objects.find((x) => x.id === id)!;
  assert.notEqual(copy.faceMaterials![2], "detail");
  mergeMaterials(d);
  assert.equal(d.materials.find((x) => x.id === copy.faceMaterials![2])?.color, "#441177");
});
test("Surface snap acts on selected points in world space", () => {
  const { doc } = applyCommands(defaultDoc(), [["primitive", "cube", "Target", [4, 0, 0]]]);
  const o = doc.objects[0],
    m = doc.geometries[o.geometryId!].mesh;
  const result = snapVertices(doc, o, m, doc.objects.at(-1)!.id, [1]);
  assert.equal(result.pos[3], 3);
  assert.deepEqual(result.pos.slice(6), m.pos.slice(6));
});
test("Bézier handles change the swept surface", () => {
  const tube = (points: typeof initialPath) =>
    geometryGraph(createCube(), [{ kind: "path", value: 0.1, delta: [0, 0, 0], input: 0, second: 0, points }], 1);
  const changed = structuredClone(initialPath);
  changed[1][1] += 2;
  assert.notDeepEqual(tube(changed).pos, tube(initialPath).pos);
  assert.equal(tube(changed).uvs!.length, 576);
});
