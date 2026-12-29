import { test } from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { bridge, geometryGraph, shrinkwrap, slide, type GeoNode } from "../src/modeler/creation";
import { createCube, createPlane, createSphere } from "../src/modeler/primitives";
import { bevelAll, edgeList, edgeKey, cutPlane, validateMesh, vertexNormals, type PolyMesh } from "../src/modeler/mesh";
import { layerAmount, refine, switchDetail } from "../src/modeler/detail";
import { unwrap, islands, transformUV } from "../src/modeler/uv";
import { voxelRemesh } from "../src/modeler/remesh";
import type { GeoAsset } from "../src/modeler/types";

function closed(m: PolyMesh) {
  assert.equal(validateMesh(m), null);
  const counts = new Map<string, number>();
  for (const f of m.faces)
    f.forEach((a, i) => {
      const k = edgeKey(a, f[(i + 1) % f.length]);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    });
  assert.ok([...counts.values()].every((v) => v === 2));
}
test("two boundary rings bridge without holes", () => {
  const m = createCube();
  m.faces = m.faces.slice(0, 2);
  closed(bridge(m, edgeList(m)));
  assert.throws(() =>
    bridge(m, [
      [0, 1],
      [1, 2],
    ]),
  );
});
test("slide follows quad rails without changing the base mesh", () => {
  const m = createPlane(2, 2, 2);
  const out = slide(
    m,
    [
      [3, 4],
      [4, 5],
    ],
    0.25,
  );
  assert.equal(m.pos[14], 0);
  assert.equal(Math.abs(out.pos[14]), 0.25);
  assert.equal(out.pos[11], out.pos[14]);
  assert.equal(out.pos[14], out.pos[17]);
});
test("BVH projection moves points to closest surface", () => {
  const m = createCube();
  const projected = shrinkwrap(m, createPlane(4, 4, 1), 1, 0);
  assert.ok(projected.pos.every((v, i) => i % 3 !== 1 || v === 0));
});
test("profile bevel and area weighting", () => {
  const a = bevelAll(createCube(), 0.15, 3, 0.25),
    b = bevelAll(createCube(), 0.15, 3, 0.8);
  closed(a);
  closed(b);
  assert.notDeepEqual(a.pos, b.pos);
  const box = createCube(1, 2, 3);
  assert.notDeepEqual(vertexNormals(box), vertexNormals({ ...box, normalWeight: 0 }));
});
test("graph branches join and remain editable", () => {
  const cube = createCube();
  const node: GeoNode = { kind: "path", input: 0, second: 0, value: 0.05, delta: [3, 0, 0] };
  const nodes: GeoNode[] = [
    node,
    { ...node, kind: "array", input: 1, value: 3 },
    { ...node, kind: "join", input: 2, second: 0 },
  ];
  const out = geometryGraph(cube, nodes, 3);
  assert.equal(out.faces.length, 6 + 3 * 48 * 12);
  assert.equal(validateMesh(out), null);
  assert.equal(cube.faces.length, 6);
  assert.throws(() => geometryGraph(cube, [{ ...node, input: 1 }], 1));
});
test("packed UV charts, explicit seams, transforms and plane cuts", () => {
  const m = unwrap(createCube());
  assert.equal(islands(m).length, 6);
  const p = createPlane(2, 2, 2);
  p.seams = ["1:4", "4:7"];
  assert.equal(islands(unwrap(p)).length, 2);
  const moved = transformUV(m, [1], 0.1, 0);
  assert.deepEqual(moved.uvs![0], m.uvs![0]);
  assert.notDeepEqual(moved.uvs![1], m.uvs![1]);
  const cut = cutPlane(m, [0, 0, 0], [1, 0, 0]);
  closed(cut);
  assert.ok(cut.faces.every((f, i) => cut.uvs![i].length === f.length));
});
test("dynamic subdivision shares edge midpoints and carries UVs and masks", () => {
  const m = unwrap(createCube());
  m.mask = Array(8).fill(0.5);
  const { mesh } = refine(m, new Vector3(0, 0, 1), 0.3, 0.2);
  closed(mesh);
  assert.ok(mesh.pos.length > m.pos.length);
  assert.equal(mesh.mask!.length, mesh.pos.length / 3);
  assert.equal(mesh.uvs!.length, mesh.faces.length);
});
test("coarse edits propagate while fine deltas and layers survive", () => {
  const asset: GeoAsset = { mesh: createCube(), rev: 1 };
  switchDetail(asset);
  asset.mesh.pos[24] += 0.2;
  const old = asset.mesh.pos[24];
  switchDetail(asset);
  asset.mesh.pos = asset.mesh.pos.map((x) => x + 1);
  switchDetail(asset);
  assert.ok(Math.abs(asset.mesh.pos[24] - old - 1) < 1e-8);
  asset.layers = [{ name: "a", amount: 1, delta: asset.mesh.pos.map(() => 0.25) }];
  layerAmount(asset, 0, 0);
  assert.ok(Math.abs(asset.mesh.pos[24] - old - 0.75) < 1e-8);
});
test("voxel rebuild produces closed quad output and rejects a plane", () => {
  const m = voxelRemesh(createSphere(1), 18);
  closed(m);
  assert.ok(m.faces.length > 0 && m.faces.every((f) => f.length === 4));
  assert.throws(() => voxelRemesh(createPlane(), 18));
});
