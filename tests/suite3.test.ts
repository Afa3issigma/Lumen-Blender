import { test } from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Vector3 } from "three";
import { defaultDoc } from "../src/modeler/store";
import { parseProject, serializeDoc } from "../src/modeler/io";
import { execute } from "../src/modeler/sandbox";
import { applyCommands } from "../src/modeler/automate";
import { scanSurfaces } from "../src/modeler/intersections";
import { angles, frameShot, withSweep } from "../src/modeler/presentation";
import { defaults } from "../src/modeler/studioCore";
import { applyPose, importPoses, exportPoses } from "../src/modeler/poses";
import { validateMesh } from "../src/modeler/mesh";

test("Frame all Studio angles for portrait and landscape without changing existing cameras", () => {
  for (const width of [360, 1280]) {
    const d = defaultDoc(),
      obj = d.objects[0],
      original = structuredClone(d.objects);
    obj.position = [10, 20, -3];
    obj.scale = [2, 0.5, 1];
    d.settings.studio = { ...defaults, width, height: 720 };
    for (const angle of Object.keys(angles)) {
      const id = frameShot(d, 1, angle, [obj.id]);
      const shot = d.objects.find((o) => o.id === id)!;
      const camera = new PerspectiveCamera(shot.fov, width / 720, 0.01, 10000);
      camera.position.set(...shot.position);
      camera.rotation.set(...shot.rotation);
      camera.updateMatrixWorld();
      const pos = d.geometries[obj.geometryId!].mesh.pos;
      for (let i = 0; i < pos.length; i += 3) {
        const p = new Vector3()
          .fromArray(pos, i)
          .multiply(new Vector3(...obj.scale))
          .add(new Vector3(...obj.position))
          .project(camera);
        assert.ok(Math.max(Math.abs(p.x), Math.abs(p.y), Math.abs(p.z)) < 1);
      }
      const render = withSweep(d, defaults, shot, 1);
      assert.equal(validateMesh(render.geometries[render.objects.at(-1)!.geometryId!].mesh), null);
      assert.equal(d.objects.length, original.length + 1);
      assert.deepEqual(d.objects.slice(1, -1), original.slice(1));
      assert.equal(parseProject(serializeDoc(d)).settings.studio?.camera, id);
    }
    d.objects.at(-1)!.locked = true;
    assert.throws(() => frameShot(d, 1, "Front"), /Unlock/);
    assert.throws(() => frameShot(d, 1, "Front", []), /visible/);
  }
});

test("Inspector separates shared edges, crossing faces, coplanar overlaps and hidden geometry", () => {
  const doc = defaultDoc(),
    o = doc.objects[0];
  assert.deepEqual(scanSurfaces(doc), []);
  const copy = { ...o, id: "copy", position: [0, 0, 0] as [number, number, number] };
  doc.objects.push(copy);
  const rows = scanSurfaces(doc);
  assert.equal(rows.length, 2);
  assert.ok(rows.every((r) => r.kind === "coplanar overlap" && r.faces.length === 6));
  copy.position = [0.5, 0.4, 0.3];
  assert.ok(scanSurfaces(doc).some((r) => r.kind === "intersection"));
  copy.visible = false;
  assert.deepEqual(scanSurfaces(doc), []);
  copy.visible = true;
  copy.position = [30, 0, 0];
  assert.deepEqual(scanSurfaces(doc), []);
  doc.objects.pop();
  doc.geometries[o.geometryId!].mesh = {
    pos: [0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0],
    faces: [
      [0, 1, 2],
      [2, 1, 3],
    ],
  };
  assert.deepEqual(scanSurfaces(doc), []);
  doc.geometries[o.geometryId!].mesh.pos[9] = 0.25;
  doc.geometries[o.geometryId!].mesh.pos[10] = 0.25;
  assert.equal(scanSurfaces(doc)[0].kind, "coplanar overlap");
});

test("Automate assigns UVs and embedded images, deletes independent copies and reports source lines", async () => {
  const d = defaultDoc(),
    o = d.objects[0];
  const png =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
  const run = async (code: string) => applyCommands(d, await execute({ objects: [], code }));
  const result = await run(`lumen.duplicate("@Cube","Test");
lumen.uv("$last","box");
lumen.texture("$last","${png}");
lumen.delete("@Cube");`);
  const copy = parseProject(serializeDoc(result.doc));
  assert.equal(copy.objects.length, d.objects.length);
  assert.equal(copy.materials.at(-1)!.mapUrl, png);
  assert.equal(copy.geometries[copy.objects.at(-1)!.geometryId!].mesh.uvs?.length, 6);
  assert.ok(!copy.geometries[o.geometryId!]);
  await assert.rejects(
    run('lumen.rename("@Cube","Target");\n\nlumen.uv("@Target",[]);'),
    /Line 3 · Command 2 · uv · @Target/,
  );
  await assert.rejects(run('lumen.texture("@Cube","https:\/\/example.com");'), /embedded/);
  assert.equal(o.name, "Cube");
  d.objects[1].parentId = o.id;
  await assert.rejects(run('lumen.delete("@Cube")'), /depends/);
});

test("Shared meshes split on UV edits and survive deletion", () => {
  const d = defaultDoc(),
    o = d.objects[0],
    g = d.geometries[o.geometryId!];
  d.objects.push({ ...o, id: "linked" });
  const loops = g.mesh.faces.map((f) => f.map(() => [0.2, 0.4]));
  const { doc } = applyCommands(d, [["uv", "linked", loops]]);
  assert.deepEqual(doc.geometries[doc.objects.at(-1)!.geometryId!].mesh.uvs, loops);
  assert.deepEqual(doc.geometries[o.geometryId!], g);
  assert.ok(applyCommands(d, [["delete", "linked"]]).doc.geometries[o.geometryId!]);
});

test("Portable poses remap bone IDs, blend rotations, respect limits and reject missing names atomically", () => {
  const o = defaultDoc().objects[0];
  o.bones = [{ id: "a", name: "Root", head: [0, 0, 0], tail: [0, 1, 0], rotation: [0, 0, 0], parentId: null }];
  o.poses = [{ name: "Lean", rotations: { a: [1, 0, 0] } }];
  const text = exportPoses(o);
  o.bones[0].id = "b";
  importPoses(o, text);
  assert.equal(o.poses[1].name, "Lean 2");
  applyPose(o, o.poses[1], 0.5);
  assert.ok(Math.abs(o.bones[0].rotation[0] - 0.5) < 1e-6);
  o.bones[0].limits = { min: [0, 0, 0], max: [0.7, 0, 0] };
  applyPose(o, o.poses[1], 1);
  assert.equal(o.bones[0].rotation[0], 0.7);
  o.bones[0].name = "Other";
  assert.throws(() => importPoses(o, text), /missing bone/);
  assert.equal(o.poses.length, 2);
});
