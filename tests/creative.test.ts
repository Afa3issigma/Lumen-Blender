import test from "node:test";
import assert from "node:assert/strict";
import { bevelEdges, initialBevel, previewBevel, type Edge } from "../src/modeler/edgeBevel";
import { createCube, createPlane } from "../src/modeler/primitives";
import { boxUnwrap, edgeList, validateMesh } from "../src/modeler/mesh";
import { auditSurface } from "../src/modeler/audit";
import { applyCommands } from "../src/modeler/automate";
import { execute } from "../src/modeler/sandbox";
import { defaultDoc, useLumen } from "../src/modeler/store";
import { serializeDoc, parseProject, buildExportRoot } from "../src/modeler/io";
import { indexedGeometry } from "../src/modeler/interchange";
import { readFileSync } from "node:fs";

const clean = { open: 0, degenerate: [], coincident: [], inward: [] };
test("Bevel all individual cube edges and every adjacent pair with UVs", () => {
  const base = boxUnwrap(createCube());
  base.mask = [0, 1, 0, 0, 0, 0, 0, 0];
  base.seams = ["0:1"];
  const edges = edgeList(base);
  for (const edge of edges) {
    const selections: Edge[][] = [
      [edge],
      ...edges.filter((e) => e !== edge && e.some((i) => edge.includes(i))).map((e) => [edge, e]),
    ];
    for (const selected of selections) {
      const result = bevelEdges(base, selected, initialBevel);
      assert.equal(validateMesh(result), null);
      assert.deepEqual(auditSurface(result), clean);
      assert.equal(result.faces.length, 6 + selected.length * 3);
      assert.equal(result.mask?.length, result.pos.length / 3);
      assert.equal(result.seams?.length, selected.some(([a, b]) => a === 0 && b === 1) ? 2 : 1);
      for (let i = 0; i < 8; i++)
        if (!selected.some((e) => e.includes(i)))
          assert.deepEqual(result.pos.slice(3 * i, 3 * i + 3), base.pos.slice(3 * i, 3 * i + 3));
      indexedGeometry(result, false).dispose();
    }
  }
});
test("Unsupported selections and oversized widths leave the base untouched", () => {
  const cube = createCube();
  for (const edges of [
    [[0, 7]],
    [
      [0, 1],
      [0, 3],
      [0, 4],
    ],
    [[0, 0]],
    [],
  ])
    assert.throws(() => bevelEdges(cube, edges as Edge[], initialBevel));
  assert.throws(() => bevelEdges(createPlane(), [[0, 1]], initialBevel));
  assert.throws(() => bevelEdges(cube, [[0, 1]], { ...initialBevel, width: 1 }));
  assert.deepEqual(cube, createCube());
});
test("Live bevel varies with profile, applies once, undoes, redoes and reopens", () => {
  const s = useLumen.getState(),
    doc = defaultDoc(),
    obj = doc.objects.find((o) => o.geometryId)!;
  s.patchUi({
    doc,
    past: [],
    future: [],
    activeId: obj.id,
    tool: "bevel",
    mode: "edit",
    elem: "edge",
    selEdges: [
      [0, 1],
      [1, 2],
    ],
  });
  const preview = previewBevel(useLumen.getState())!.mesh!;
  s.patchUi({ bevelSettings: { ...initialBevel, profile: 0.9 } });
  const changed = previewBevel(useLumen.getState())!.mesh!;
  assert.notDeepEqual(changed.pos, preview.pos);
  assert.equal(useLumen.getState().past.length, 0);
  s.editMesh(() => changed, "Bevel");
  assert.equal(useLumen.getState().past.length, 1);
  s.undo();
  assert.deepEqual(useLumen.getState().doc, doc);
  s.redo();
  const saved = parseProject(serializeDoc(useLumen.getState().doc));
  assert.deepEqual(saved.geometries[obj.geometryId!].mesh.pos, changed.pos);
  assert.deepEqual(auditSurface(saved.geometries[obj.geometryId!].mesh), clean);
});
test("Example script creates independent, exportable meshes with different finishes", async () => {
  const source = defaultDoc();
  const code = readFileSync(new URL("../examples/finishes.js", import.meta.url), "utf8");
  const result = applyCommands(source, await execute({ code, objects: [] }));
  assert.equal(result.download, true);
  const [a, b] = result.doc.objects.slice(-2);
  assert.notEqual(a.geometryId, b.geometryId);
  assert.notEqual(a.materialId, b.materialId);
  const root = buildExportRoot(result.doc, undefined, true);
  assert.ok(root.getObjectByName("Glow"));
  assert.equal(result.doc.materials.find((m) => m.id === a.materialId)?.metalness, 0.8);
  assert.equal(result.doc.materials.find((m) => m.id === b.materialId)?.emissionIntensity, 3);
  assert.equal(result.doc.geometries[a.geometryId!].mesh.faces.length, 14);
});
test("Script selection, extrusion, subdivision and rollback", () => {
  const source = defaultDoc(),
    id = source.objects.find((o) => o.geometryId)!.id;
  const snapshot = structuredClone(source);
  const ops = [
    ["primitive", "cube", "Solid"],
    ["select", "$last", "face", [0]],
    ["extrude", "$last", null, 0.3],
    ["subdivide", "$last"],
    ["select", "$last", "vert", [0, 1]],
  ];
  const { doc, selection } = applyCommands(source, ops);
  assert.deepEqual(selection?.selVerts, [0, 1]);
  assert.equal(doc.geometries[doc.objects.at(-1)!.geometryId!].mesh.faces.length, 40);
  assert.throws(() => applyCommands(source, [...ops, ["material", id, { roughness: -1 }]]), /Command 6.*roughness/);
  assert.throws(() => applyCommands(source, [...ops, ["bevel", "$last", [[0, 9999]]]]));
  assert.deepEqual(source, snapshot);
});
test("Script material values survive save and load without changing another object", () => {
  const source = defaultDoc(),
    id = source.objects.find((o) => o.geometryId)!.id;
  const patch = {
    opacity: 0.6,
    transmission: 0.8,
    metalness: 0.35,
    roughness: 0.22,
    emission: "#ffee22",
    emissionIntensity: 1.6,
    clearcoat: 0.3,
    iridescence: 0.45,
    ior: 1.5,
  };
  const { doc } = applyCommands(source, [["material", id, patch]]);
  const saved = parseProject(serializeDoc(doc));
  for (const [k, v] of Object.entries(patch)) assert.equal(saved.materials.at(-1)![k as keyof typeof patch], v);
  assert.deepEqual(saved.materials[0].color, source.materials[0].color);
});
