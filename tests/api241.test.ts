import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execute } from "../src/modeler/sandbox";
import { applyCommands } from "../src/modeler/automate";
import { defaultDoc } from "../src/modeler/store";
import { parseProject, serializeDoc } from "../src/modeler/io";
import type { Doc } from "../src/modeler/types";

async function run(doc: Doc, code: string) {
  return applyCommands(doc, await execute({ objects: doc.objects, folders: doc.folders, code }));
}

test("Explorer example preserves nested membership, active mesh and face materials", async () => {
  const { doc, mergedId } = await run(defaultDoc(), readFileSync("examples/folders.js", "utf8"));
  const saved = parseProject(serializeDoc(doc)),
    part = saved.objects.find((o) => o.id === mergedId)!;
  assert.equal(part.name, "Pedestal");
  assert.equal(part.folderId, saved.folders![1].id);
  assert.equal(saved.folders![1].name, "Pedestals");
  assert.equal(saved.folders![1].parentId, saved.folders![0].id);
  assert.deepEqual(part.position, [3, 0.15, 0]);
  assert.equal(saved.geometries[part.geometryId!].mesh.faces.length, 12);
  assert.equal(Object.keys(part.faceMaterials!).length, 6);
});
test("Folder snapshots, recursive controls, nesting, root moves and removal keep objects", async () => {
  const { doc } = await run(
    defaultDoc(),
    `
 lumen.createFolder("A");lumen.createFolder("B");
 lumen.moveFolder("@B","@A");lumen.moveToFolder("@Cube","@B");
 lumen.setFolderLocked("@A",true);lumen.setFolderVisible("@A",false);`,
  );
  assert.equal(doc.objects[0].visible, false);
  assert.equal(doc.objects[0].locked, true);
  assert.equal(doc.objects[1].locked, false);
  const next = await run(
    doc,
    `
 const parent=lumen.folders[0].id;
 lumen.setFolderVisible(parent,true);lumen.setFolderLocked(parent,false);
 lumen.removeFolder(lumen.objects[0].folderId);`,
  );
  assert.equal(next.doc.objects[0].folderId, doc.folders![0].id);
  assert.equal(next.doc.objects[0].visible, true);
  assert.equal(next.doc.objects[0].locked, false);
  const root = await run(next.doc, 'lumen.moveToFolder("@Cube",null);lumen.removeFolder("@A")');
  assert.equal(root.doc.objects[0].folderId, undefined);
  assert.equal(root.doc.folders?.length, 0);
});
test("Failed folder and merge commands roll back safely", async () => {
  const d = defaultDoc(),
    before = structuredClone(d);
  await assert.rejects(run(d, 'lumen.createFolder("F");lumen.moveFolder("@F","@F")'), /itself/);
  await assert.rejects(
    run(d, 'lumen.createFolder("F");lumen.createFolder("F");lumen.removeFolder("@F")'),
    /Expected one folder/,
  );
  await assert.rejects(run(d, 'lumen.createFolder("F");lumen.setFolderVisible("@F",1)'), /true or false/);
  await assert.rejects(
    run(d, 'lumen.duplicate("@Cube","Copy");lumen.mergeMeshes(["@Cube","@Copy"],"@Sun")'),
    /active mesh/,
  );
  await assert.rejects(run(d, 'lumen.mergeMeshes(["@Cube","@Cube"])'), /distinct/);
  await assert.rejects(
    run(
      d,
      'lumen.createFolder("F");lumen.moveToFolder("@Cube","@F");lumen.setFolderLocked("@F",true);lumen.duplicate("@Cube","Copy")',
    ),
    /locked/,
  );
  assert.deepEqual(d, before);
});
test("Merging existing objects resets element selection and keeps $last valid", async () => {
  const d = (await run(defaultDoc(), 'lumen.duplicate("@Cube","Copy")')).doc;
  const result = await run(
    d,
    'lumen.select("@Copy","face",[0]);lumen.mergeMeshes(["@Cube","@Copy"]);lumen.rename("$last","Joined")',
  );
  assert.equal(result.doc.objects[0].name, "Joined");
  assert.equal(result.selection, undefined);
  assert.equal(result.mergedId, d.objects[0].id);
});
