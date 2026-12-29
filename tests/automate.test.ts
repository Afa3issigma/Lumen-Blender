import { test } from "node:test";
import assert from "node:assert/strict";
import { execute } from "../src/modeler/sandbox";
import { applyCommands } from "../src/modeler/automate";
import { loopCut } from "../src/modeler/mesh";
import { ancestors } from "../src/modeler/hierarchy";
import type { Doc, SceneObject } from "../src/modeler/types";
const source: Doc = {
  objects: [],
  materials: [],
  geometries: {},
  cursor: [0, 0, 0],
  settings: { frameStart: 1, frameEnd: 60, fps: 24, interp: "linear" },
};

test("sandbox has no browser or Node globals", async () => {
  const commands = await execute({
    objects: [],
    code: 'console.log([typeof fetch,typeof document,typeof process]);lumen.primitive("cube","Test");',
  });
  const result = applyCommands(source, commands);
  assert.equal(result.doc.objects.length, 1);
  assert.equal(result.log[0], '["undefined","undefined","undefined"]');
  assert.equal(source.objects.length, 0);
});
test("invalid commands roll back", () => {
  assert.throws(() =>
    applyCommands(source, [
      ["primitive", "cube", "Test"],
      ["move", "missing", [1, 0, 0]],
    ]),
  );
  assert.equal(source.objects.length, 0);
});
test("parent cycles are rejected", () => {
  const a = { id: "a", parentId: "b" } as SceneObject;
  const b = { id: "b", parentId: "a" } as SceneObject;
  assert.throws(() =>
    ancestors(
      a,
      new Map([
        ["a", a],
        ["b", b],
      ]),
    ),
  );
});
test("loop placement keeps both UV edges aligned", () => {
  const { mesh } = loopCut(
    {
      pos: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0],
      faces: [[0, 1, 2, 3]],
      uvs: [
        [
          [0, 0],
          [1, 0],
          [1, 1],
          [0, 1],
        ],
      ],
    },
    0,
    0,
    0.25,
  );
  assert.deepEqual(mesh.pos.slice(-6), [0.25, 0, 0, 0.25, 1, 0]);
  assert.deepEqual(mesh.uvs?.[0], [
    [0, 0],
    [0.25, 0],
    [0.25, 1],
    [0, 1],
  ]);
});

import { evaluateMesh } from "../src/modeler/evaluate";
import { sampleObject } from "../src/modeler/anim";
test("bone keys deform a bound mesh, including twist without modifiers", () => {
  const { doc } = applyCommands(source, [["primitive", "cube", "Test"]]);
  const obj = doc.objects[0];
  const arm: SceneObject = {
    ...obj,
    id: "rig",
    kind: "armature",
    geometryId: undefined,
    bones: [{ id: "joint", name: "Joint", parentId: null, head: [0, 0, 0], tail: [0, 1, 0], rotation: [0, 0, 0] }],
    keyframes: [
      { frame: 1, boneId: "joint", boneRotation: [0, 0, 0] },
      { frame: 11, boneId: "joint", boneRotation: [0, Math.PI, 0] },
    ],
  };
  doc.objects.push(arm);
  obj.armatureId = arm.id;
  obj.skin = Array.from({ length: 8 }, () => [{ boneId: "joint", weight: 1 }]);
  const pose = sampleObject(arm, 6, "linear");
  const base = evaluateMesh(obj, doc);
  const result = evaluateMesh(obj, doc, { posed: [{ ...arm.bones![0], rotation: pose.boneRot.joint }] });
  assert.ok(Math.abs(result.pos[0] - base.pos[2]) < 1e-6);
  assert.ok(Math.abs(result.pos[2] + base.pos[0]) < 1e-6);
});
