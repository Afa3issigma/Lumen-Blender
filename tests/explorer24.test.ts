import { test } from "node:test";
import assert from "node:assert/strict";
import { defaultDoc, useLumen } from "../src/modeler/store";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { moveFolder, moveObjects, removeFolder, treeIndex } from "../src/modeler/sceneTree";
import { mergeMeshes } from "../src/modeler/merge";
import { inspectExport } from "../src/modeler/exportAudit";
import { objectMatrixElements } from "../src/modeler/evaluate";
import { boxUnwrap, transformMesh } from "../src/modeler/mesh";
import { makeMaterial } from "../src/modeler/materials";

test("Legacy collections, nested filters, moves and folder removal preserve object parenting", () => {
  const source = defaultDoc();
  source.objects[0].collection = "Models";
  const doc = parseProject(serializeDoc(source));
  const [o, parent] = doc.objects;
  o.parentId = parent.id;
  const root = doc.folders![0].id;
  doc.folders!.push({ id: "props", name: "Props", parentId: null });
  moveFolder(doc, "props", root);
  moveObjects(doc, [o.id], "props");
  assert.throws(() => moveFolder(doc, root, "props"), /itself/);
  const tree = treeIndex(doc, "Models", "mesh");
  assert.deepEqual(tree.results, [o]);
  assert.deepEqual(tree.members.get(root), [o]);
  assert.equal(tree.matched.size, 3);
  const saved = parseProject(serializeDoc(doc));
  assert.equal(saved.objects[0].folderId, "props");
  removeFolder(doc, "props");
  assert.equal(o.folderId, root);
  assert.equal(o.parentId, parent.id);
  removeFolder(doc, root);
  assert.equal(o.folderId, undefined);
});
test("Reject cyclic folder imports", () => {
  const d = defaultDoc();
  d.folders = [
    { id: "A", parentId: "B", name: "A" },
    { id: "B", parentId: "A", name: "B" },
  ];
  assert.throws(() => parseProject(serializeDoc(d)), /cycle/);
});
function fixture() {
  const doc = defaultDoc(),
    host = doc.objects[0],
    geo = doc.geometries[host.geometryId!];
  geo.mesh = boxUnwrap(geo.mesh);
  geo.mesh.seams = ["0:1"];
  geo.mesh.mask = Array(8).fill(0.25);
  const gold = makeMaterial("Gold", { color: "#ffaa00" });
  doc.materials.push(gold);
  const source = structuredClone(host);
  source.id = "source";
  source.materialId = gold.id;
  source.parentId = doc.objects[1].id;
  source.scale = [-1, 2, 1];
  source.position = [3, 1, 4];
  host.faceMaterials = { 1: gold.id };
  const linked = structuredClone(host);
  linked.id = "linked";
  doc.objects.push(source, linked);
  return { doc, host, source, linked, geo, gold };
}
test("Merge keeps active space, negative winding, face finishes, seams, UVs and linked originals", () => {
  const { doc, host, source, linked, geo, gold } = fixture();
  const world = transformMesh(geo.mesh, objectMatrixElements(source, doc));
  mergeMeshes(doc, [source.id, host.id], host.id);
  const joined = doc.geometries[host.geometryId!].mesh;
  assert.deepEqual(joined.pos.slice(24), world.pos);
  assert.equal(joined.uvs!.length, 12);
  assert.deepEqual(joined.uvs![6], geo.mesh.uvs![0].slice().reverse());
  assert.deepEqual(joined.faces[6], geo.mesh.faces[0].map((i) => i + 8).reverse());
  assert.deepEqual(joined.seams, ["0:1", "8:9"]);
  assert.equal(joined.mask!.length, 16);
  assert.equal(host.faceMaterials![1], gold.id);
  assert.equal(host.faceMaterials![6], gold.id);
  assert.equal(doc.geometries[linked.geometryId!].mesh.faces.length, 6);
  assert.equal(parseProject(serializeDoc(doc)).objects[0].faceMaterials![6], gold.id);
});
test("Merge is atomic, respects locks, dependencies, animated meshes, undo and redo", () => {
  const { doc, host, source, linked } = fixture();
  const ids = [host.id, source.id];
  linked.parentId = source.id;
  assert.throws(() => mergeMeshes(doc, ids, host.id), /depends/);
  linked.parentId = null;
  source.keyframes = [{ frame: 1, position: [0, 0, 0] }];
  assert.throws(() => mergeMeshes(doc, ids, host.id), /static/);
  source.keyframes = [];
  source.locked = true;
  const s = useLumen.getState();
  s.loadDoc(doc);
  s.patchUi({ selectedIds: ids, activeId: host.id });
  s.joinSelected();
  assert.equal(useLumen.getState().past.length, 0);
  s.deleteSelection();
  assert.equal(useLumen.getState().doc.objects.length, 6);
  s.editDoc((d) => {
    d.objects.find((o) => o.id === source.id)!.locked = false;
  });
  s.joinSelected();
  assert.equal(useLumen.getState().doc.objects.length, 5);
  s.undo();
  assert.equal(useLumen.getState().doc.objects.length, 6);
  s.redo();
  assert.equal(useLumen.getState().doc.objects.length, 5);
});
test("GLB audit counts split vertices, ignores hidden objects and flags current shape weights", () => {
  const d = defaultDoc(),
    o = d.objects[0];
  o.shapes = [{ id: "test", name: "Shape", weight: 0, delta: Array(24).fill(0) }];
  const result = inspectExport(d);
  assert.equal(result.base, 8);
  assert.equal(result.vertices, 24);
  assert.match(result.issues[0], /Shape weights/);
  o.visible = false;
  assert.equal(inspectExport(d).vertices, 0);
});

test("Explorer snapshots share unedited buffers and isolate later mesh updates", () => {
  const d = defaultDoc(),
    o = d.objects[0],
    id = o.geometryId!,
    mesh = d.geometries[id].mesh;
  const s = useLumen.getState();
  s.loadDoc(d);
  s.editTree((doc) => {
    doc.objects[0].name = "First";
  });
  s.editTree((doc) => {
    doc.objects[0].name = "Second";
  });
  assert.equal(useLumen.getState().past[0].geometries[id].mesh, mesh);
  const modified = structuredClone(mesh);
  modified.pos[0] += 9;
  s.beginChange();
  s.writeMesh(modified);
  s.undo();
  s.undo();
  assert.equal(useLumen.getState().doc.objects[0].name, "First");
  assert.deepEqual(useLumen.getState().doc.geometries[id].mesh, mesh);
  s.undo();
  assert.equal(useLumen.getState().doc.objects[0].name, "Cube");
  s.redo();
  s.redo();
  s.redo();
  assert.deepEqual(useLumen.getState().doc.geometries[id].mesh, modified);
});
