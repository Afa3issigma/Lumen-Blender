import test from "node:test";
import assert from "node:assert/strict";
import { Vector3 } from "three";
import { readFileSync } from "node:fs";
import { execute } from "../src/modeler/sandbox";
import { runCommands, scriptObjects } from "../src/modeler/automate";
import { environment, setEnvironment } from "../src/modeler/environment";
import { planViews } from "../src/modeler/previews";
import { defaultDoc } from "../src/modeler/store";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { defaults, useLOD } from "../src/modeler/studioCore";
import { ready, reduceLevels } from "../src/modeler/simplify";
import { createSphere } from "../src/modeler/primitives";
import { auditSurface } from "../src/modeler/audit";
import { vertexNormals, validateMesh } from "../src/modeler/mesh";
import { preview } from "../scripts/preview";

test("Automatic cameras share a centre, respect frame and aspect, and leave scene cameras untouched", () => {
  const d = defaultDoc(),
    o = d.objects[0];
  o.position = [7, 3, -2];
  const before = serializeDoc(d);
  for (const width of [320, 1280]) {
    const { cameras } = planViews(d, { width, height: 600, turntable: 8, selection: [o.id] });
    assert.equal(cameras.length, 14);
    for (const cam of cameras) {
      const p = new Vector3(...o.position).project(cam);
      assert.ok(Math.abs(p.x) + Math.abs(p.y) < 1e-6);
      for (const x of [-1, 1])
        for (const y of [-1, 1])
          for (const z of [-1, 1]) {
            const v = new Vector3(x, y, z).add(new Vector3(...o.position)).project(cam);
            assert.ok(Math.max(Math.abs(v.x), Math.abs(v.y), Math.abs(v.z)) < 1);
          }
    }
    assert.ok(cameras[0].position.z > o.position[2] && cameras[1].position.z < o.position[2]);
    assert.ok(cameras[2].position.x < o.position[0] && cameras[3].position.x > o.position[0]);
    assert.ok(cameras[4].position.y > o.position[1]);
  }
  const shot = d.objects.find((x) => x.kind === "camera")!;
  assert.deepEqual(planViews(d, { views: ["@" + shot.name] }).cameras[0].position.toArray(), shot.position);
  assert.throws(() => planViews(d, { width: 0 }), /dimensions/);
  assert.throws(() => planViews(d, { views: ["@missing"] }), /camera/);
  assert.equal(serializeDoc(d), before);
});
test("Missing Chromium reports the required preview backend", async () => {
  const previous = process.env.LUMEN_CHROMIUM;
  try {
    process.env.LUMEN_CHROMIUM = "/missing/lumen-test-chromium";
    await assert.rejects(preview(defaultDoc(), {}), /LUMEN_CHROMIUM.*WebGL 2/);
  } finally {
    if (previous === undefined) delete process.env.LUMEN_CHROMIUM;
    else process.env.LUMEN_CHROMIUM = previous;
  }
});
test("Environment, quality and preview options survive Automate and native roundtrip", async () => {
  const d = defaultDoc();
  const ops = await execute({ objects: [], code: readFileSync("examples/previews.js", "utf8") });
  const { doc, previews } = await runCommands(d, ops);
  const config = parseProject(serializeDoc(doc)).settings.studio!;
  assert.equal(config.power, 1.2);
  assert.equal(config.angle, 45);
  assert.equal(config.sky, false);
  assert.equal(config.preset, "softbox");
  assert.equal(previews?.turntable, 8);
  assert.throws(() => setEnvironment(d, { intensity: -1 }), /Invalid/);
  const a = await environment({ ...defaults, quality: "low" }),
    b = await environment(config);
  assert.ok(a.image.width < b.image.width);
  a.dispose();
  b.dispose();
});
test("LOD generation retains source, animation and materials and skips bound data", async () => {
  const d = defaultDoc(),
    o = d.objects[0];
  const g = d.geometries[o.geometryId!];
  g.mesh = createSphere(1, 32, 16);
  o.primitive = null;
  o.faceMaterials = Object.fromEntries(g.mesh.faces.slice(0, 64).map((_, i) => [i, "other"]));
  d.materials.push({ ...d.materials[0], id: "other" });
  o.keyframes = [{ frame: 1, position: [1, 2, 3] }];
  const before = serializeDoc(d);
  const ops = await execute({
    objects: scriptObjects(d),
    code: 'lumen.generateLODs("@Cube",{levels:[1,.65,.3]});',
  });
  const { doc } = await runCommands(d, ops);
  assert.equal(serializeDoc(d), before);
  assert.deepEqual(doc.objects[0], o);
  const copies = doc.objects.slice(d.objects.length);
  assert.ok(copies.length >= 1);
  for (const copy of copies) {
    assert.equal(copy.visible, false);
    assert.deepEqual(copy.keyframes, o.keyframes);
    assert.ok(Object.values(copy.faceMaterials!).includes("other"));
    const m = doc.geometries[copy.geometryId!].mesh;
    assert.equal(validateMesh(m), null);
    assert.ok(vertexNormals(m).every(Number.isFinite));
  }
  useLOD(doc, doc.objects[0], 1);
  assert.ok(copies[0].visible && !doc.objects[0].visible);
  useLOD(doc, doc.objects[0], 0);
  assert.ok(!copies[0].visible && doc.objects[0].visible);
  o.shapes = [{ id: "key", name: "key", weight: 0, delta: g.mesh.pos.map(() => 0) }];
  assert.match((await runCommands(d, ops)).warnings[0], /skipped/);
});
test("Closed textured shell reduces without opening seams, losing UVs or inverting faces", async () => {
  const doc = defaultDoc();
  const commands = await execute({
    objects: scriptObjects(doc),
    code: readFileSync("examples/ripple-hd.js", "utf8"),
  });
  const source = (await runCommands(doc, commands)).doc;
  const shell = source.objects.find((o) => o.name === "Ripple")!;
  const mesh = source.geometries[shell.geometryId!].mesh;
  await ready;
  const result = reduceLevels(mesh, [1, 0.65, 0.3, 0.1]);
  assert.ok(result.levels.length >= 2);
  for (const m of result.levels) {
    assert.equal(m.faces.length, m.uvs!.length);
    assert.deepEqual(auditSurface(m), { open: 0, inward: [], coincident: [], degenerate: [] });
  }
  assert.throws(() => reduceLevels(mesh, [0.3, 0.8]), /descending/);
});

test("Cleanup welds only compatible pairs and drops zero-area triangles on copies",async()=>{
  await ready;
  const mesh={
    pos:[0,0,0, 1,0,0, 0,1,0, 1,0,0, 1,1,0, 0,1,0],
    faces:[[0,1,2],[3,4,5],[1,1,2]],
    uvs:[[[0,0],[1,0],[0,1]],[[1,0],[1,1],[0,1]],[[1,0],[1,0],[0,1]]]
  };
  const copy=reduceLevels(mesh,[.67]);
  assert.match(copy.warnings[0],/2 compatible vertices welded, 1 degenerate/);
  assert.equal(copy.levels[0].faces.length,2);
  assert.equal(copy.levels[0].pos.length/3,4);
  assert.equal(mesh.pos.length/3,6);
  mesh.uvs[1][0]=[.1,.2];
  const split=reduceLevels(mesh,[.67]);
  assert.equal(split.levels[0].pos.length/3,6);
});
