import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execute } from "../src/modeler/sandbox";
import { applyCommands, scriptObjects } from "../src/modeler/automate";
import { defaultDoc } from "../src/modeler/store";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { auditSurface } from "../src/modeler/audit";
import { validateMesh, vertexNormals, edgeKey } from "../src/modeler/mesh";
import { buildSurface } from "../src/modeler/surfaces";
import type { Vec3 } from "../src/modeler/types";

test("Ripple: mixed section counts, reversed winding, caps, sweep and UV seams survive edits and reload", async () => {
  const d = defaultDoc();
  const commands = await execute({
    objects: scriptObjects(d),
    code: readFileSync("examples/surfaces.js", "utf8"),
  });
  const model = applyCommands(d, commands).doc;
  const edited = applyCommands(model, [["move", "@Brass handle", [0.1, 0, 0]]]).doc;
  const copy = parseProject(serializeDoc(edited));
  assert.equal(copy.objects.find((o) => o.name === "Brass handle")!.position[0], 0.1);
  assert.equal(copy.objects.find((o) => o.name === "Stopper")!.keyframes.length, 2);
  assert.equal(Object.keys(copy.geometries).length, 3);
  for (const { mesh } of Object.values(copy.geometries)) {
    assert.equal(validateMesh(mesh), null);
    assert.deepEqual(auditSurface(mesh), { open: 0, degenerate: [], coincident: [], inward: [] });
    const edges = new Map<string, number>();
    const us = new Map<number, Set<number>>();
    mesh.faces.forEach((face, f) => {
      assert.equal(mesh.uvs![f].length, face.length);
      face.forEach((i, j) => {
        const edge = edgeKey(i, face[(j + 1) % face.length]);
        edges.set(edge, (edges.get(edge) ?? 0) + 1);
        const uv = mesh.uvs![f][j];
        assert.ok(uv.every(Number.isFinite));
        if (!us.has(i)) us.set(i, new Set());
        us.get(i)!.add(uv[0]);
      });
    });
    assert.ok([...edges.values()].every((v) => v === 2));
    assert.ok([...us.values()].some((u) => u.has(0) && u.has(1)));
    assert.ok(vertexNormals(mesh).every(Number.isFinite));
  }
});
test("Open strips can omit UVs, invalid inputs give actionable failures", () => {
  const p = {
    points: [
      [0, 0, 0],
      [1, 0, 0],
    ] as Vec3[],
    resolution: 8,
  };
  const q = {
    points: [
      [1, 1, 0],
      [0, 1, 0],
    ] as Vec3[],
  };
  const strip = buildSurface("loft", [p, q], { resolution: 8, generateUVs: false }).mesh;
  assert.equal(strip.faces.length, 8);
  assert.equal(strip.uvs, undefined);
  assert.equal(auditSurface(strip).open, 18);
  assert.throws(() => buildSurface("loft", [p, q], { capped: true }), /closed/);
  assert.throws(() => buildSurface("loft", [p, p], {}), /Degenerate/);
  assert.throws(() => buildSurface("loft", [p, q], { resolution: 1000 }), /Resolution/);
  assert.throws(
    () =>
      buildSurface("sweep", p, {
        points: [
          [0, 0, 0],
          [Infinity, 0, 1],
        ],
      }),
    /finite/,
  );
  assert.throws(
    () =>
      buildSurface("sweep", p, {
        points: [
          [0, 0, 0],
          [0, 1, 0],
          [0, 0, 0],
        ],
      }),
    /reverses/,
  );
});
test("Bounded QuickJS scripts cannot access the host, cancelled runs never commit", async () => {
  const d = defaultDoc();
  const original = serializeDoc(d);
  await assert.rejects(
    execute({ objects: [], timeout: 100, code: 'lumen.delete("@Cube");while(true){}' }),
    /time limit/,
  );
  assert.equal(serializeDoc(d), original);
  const ops = await execute({
    objects: [],
    memory: 8,
    code: "console.log([typeof require, typeof process, typeof fetch, typeof document])",
  });
  assert.deepEqual(JSON.parse(applyCommands(d, ops).log[0]), Array(4).fill("undefined"));
});
