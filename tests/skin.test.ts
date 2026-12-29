import { test } from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { objectsFromGroup, buildExportRoot, parseProject, serializeDoc } from "../src/modeler/io";
import { evaluateMesh } from "../src/modeler/evaluate";
import { influences } from "../src/modeler/skin";
import { useLumen } from "../src/modeler/store";
import type { Doc } from "../src/modeler/types";

function fixture(): Doc {
  const group = new THREE.Group();
  const parent = new THREE.Group();
  parent.position.x = 2;
  const a = new THREE.Bone(),
    b = new THREE.Bone();
  a.name = "Hip";
  b.name = "Knee";
  b.position.y = 1;
  parent.add(a);
  a.add(b);
  const g = new THREE.BufferGeometry();
  g.setAttribute(
    "position",
    new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, -1, 0, 0], 3),
  );
  g.setAttribute(
    "skinIndex",
    new THREE.Uint16BufferAttribute([0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0], 4),
  );
  g.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array(6).fill([1, 0, 0, 0]).flat(), 4));
  const m = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial());
  m.name = "Body";
  group.add(m, parent);
  group.updateMatrixWorld(true);
  m.bind(new THREE.Skeleton([a, b]), new THREE.Matrix4());
  const tracks = [new THREE.VectorKeyframeTrack("Knee.position", [0, 1], [0, 1, 0, 0, 2, 0])];
  return {
    ...objectsFromGroup(group, 24, [new THREE.AnimationClip("Bend", 1, tracks)]),
    settings: { fps: 24, frameStart: 1, frameEnd: 25, interp: "linear" },
    cursor: [0, 0, 0],
  };
}

test("external skeleton, mesh before joints, non-indexed coincident vertices and inverse bind", () => {
  const doc = fixture();
  const body = doc.objects[0];
  assert.equal(body.jointBinding!.inverses[0][12], -2);
  const posed = evaluateMesh(body, doc, { frame: 25 });
  assert.equal(posed.pos.length, 18);
  assert.equal(posed.pos[1], 0);
  assert.equal(posed.pos[10], 1);
  const root = buildExportRoot(doc, [body.id], true);
  const m = root.getObjectByName("Body") as THREE.SkinnedMesh;
  assert.equal(m.skeleton.bones[1].name, "Knee");
  assert.equal(m.geometry.getAttribute("skinIndex").getX(3), 1);
});
test("weight edits normalize, undo and redo without detaching", () => {
  const doc = fixture();
  const body = doc.objects[0];
  const b = body.jointBinding!;
  useLumen.getState().loadDoc(doc);
  useLumen.setState({ activeId: body.id, selVerts: [0, 1, 3] });
  const weights = () => influences(useLumen.getState().doc.objects[0], 0).map((w) => w.weight);
  useLumen.getState().assignWeight(b.joints[1], 0.35);
  assert.deepEqual(influences(useLumen.getState().doc.objects[0],3).map(w=>w.weight),[0.65,0.35]);
  assert.deepEqual(weights(), [0.65, 0.35]);
  useLumen.getState().undo();
  assert.deepEqual(weights(), [1]);
  useLumen.getState().redo();
  assert.deepEqual(weights(), [0.65, 0.35]);
});
test("corrupt bindings and topology changes fail explicitly", () => {
  const doc = fixture();
  doc.objects[0].jointBinding!.indices[0] = 99;
  assert.throws(() => parseProject(serializeDoc(doc)), /Invalid joint/);
  const clean = fixture();
  clean.objects[0].modifiers.push({ id: "sub", type: "subsurf", enabled: true });
  assert.throws(() => buildExportRoot(clean, undefined, true), /topology/);
});
