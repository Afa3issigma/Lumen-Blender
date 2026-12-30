import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as T from "three";
import { execute } from "../src/modeler/sandbox";
import { applyCommands } from "../src/modeler/automate";
import { defaultDoc } from "../src/modeler/store";
import { solveIK } from "../src/modeler/motion";
import { posedBones } from "../src/modeler/evaluate";
import { studioRig } from "../src/modeler/lighting";
import { changeRate } from "../src/modeler/tracks";
import { sampleObject } from "../src/modeler/anim";
import type { Bone } from "../src/modeler/types";

test("Pole points either elbow toward the specified side of the target axis", () => {
  const bones: Bone[] = [
    { id: "a", name: "Upper", parentId: null, head: [0, 0, 0], tail: [0, 1, 0], rotation: [0, 0, 0] },
    { id: "b", name: "Lower", parentId: "a", head: [0, 1, 0], tail: [0, 2, 0], rotation: [0, 0, 0] },
  ];
  for (const sign of [-1, 1]) {
    assert.ok(solveIK(bones, "b", [0, 1, 0], 2, [0, 0, sign]) < 1e-6);
    assert.ok(posedBones(bones).get("a")!.tail[2] * sign > 0.85);
  }
  assert.throws(() => solveIK(bones, "b", [0, 1, 0], 2, [0, 2, 0]), /axis/);
  assert.ok(Math.abs(solveIK(bones, "b", [0, 4, 0], 2, [1, 0, 0]) - 2) < 1e-6);
});
test("Automate creates two independent clips, sets camera and lights, and rejects invalid controls", async () => {
  const base = defaultDoc(),
    commands = await execute({ objects: [], code: readFileSync("examples/motion.js", "utf8") });
  const { doc } = applyCommands(base, commands);
  const cube = doc.objects[0];
  assert.equal(cube.clipName, "Slide");
  assert.deepEqual(cube.otherClips!.find((c) => c.name === "Lift")!.keys[1].position, [0, 2, 0]);
  assert.deepEqual(cube.keyframes[1].position, [2, 0, 0]);
  assert.equal(doc.objects.find((o) => o.kind === "camera")!.fov, 40);
  assert.equal(doc.objects.find((o) => o.name === "Sun")!.lightIntensity, 3.5);
  assert.throws(() => applyCommands(doc, [["clip", "@Cube", "Lift"]]), /unique/);
  assert.throws(() => applyCommands(doc, [["camera", "@Camera", { fov: -1 }]]), /fov/);
  assert.throws(() => applyCommands(doc, [["light", "@Sun", { position: [1] }]]), /three/);
  changeRate(doc, 60);
  assert.equal(cube.keyframes[2].frame, 121);
  assert.equal(cube.otherClips![1].keys[1].frame, 61);
  assert.equal(base.objects[0].keyframes.length, 0);
});
test("Studio presets update three lights in place and aim at an offset cursor", () => {
  const doc = defaultDoc();
  doc.cursor = [2, 4, 6];
  for (const name of ["Softbox", "Neon", "Golden hour"]) {
    studioRig(doc, name);
    assert.equal(doc.objects.length, 7);
    for (const o of doc.objects.slice(4)) {
      const dir = new T.Vector3(0, 0, -1).applyEuler(new T.Euler(...o.rotation));
      assert.ok(dir.dot(new T.Vector3(...doc.cursor).sub(new T.Vector3(...o.position)).normalize()) > 0.99999);
    }
  }
});
test("Imported rotation takes the short arc through 180 degrees while hand-keyed turns keep revolutions", () => {
  const o = defaultDoc().objects[0];
  o.keyframes = [
    { frame: 1, rotation: [0, 0, 3], source: { rotation: { mode: "linear" } } },
    { frame: 2, rotation: [0, 0, -3] },
  ];
  assert.ok(Math.abs(sampleObject(o, 1.5, "smooth").rotation![2]) > 3.14);
  delete o.keyframes[0].source;
  assert.equal(sampleObject(o, 1.5, "smooth").rotation![2], 0);
});
