import * as T from "three";
import { sampleObject } from "./anim";
import type { LumenState } from "./store";
import { ancestors } from "./hierarchy";
import { influences } from "./skin";
import type { SceneObject } from "./types";

export function motionView(scene: T.Scene) {
  const group = new T.Group();
  scene.add(group);
  let stamp = "",
    weights: T.Points | undefined;
  function clear() {
    for (const child of [...group.children]) {
      if (child instanceof T.Line || child instanceof T.Points) {
        child.geometry.dispose();
        child.material.dispose();
      }
      group.remove(child);
    }
    weights = undefined;
  }
  function sync(s: LumenState, mesh?: T.Mesh) {
    const brush = s.weightBrush;
    const painting = brush && s.activeId === brush.obj && s.mode === "edit" && s.elem === "vert";
    const enabled = s.timelineOpen && (s.onion || s.motionPath);
    const next = painting
      ? [s.revision, brush.obj, brush.joint].join("|")
      : enabled
        ? [s.revision, s.activeId, s.motionPath, s.onion, s.onion ? s.frame : 0].join("|")
        : "";
    if (next === stamp) return;
    stamp = next;
    clear();
    const o = s.doc.objects.find((x) => x.id === s.activeId);
    if (!o || !next) return;
    if (painting && mesh && o.geometryId) {
      const p = s.doc.geometries[o.geometryId].mesh.pos;
      const geo = new T.BufferGeometry().setAttribute("position", new T.Float32BufferAttribute(p, 3));
      const colors = new Float32Array(p.length);
      for (let i = 0; i < p.length / 3; i++)
        weightColor(influences(o, i).find((w) => w.boneId === brush.joint)?.weight ?? 0).toArray(colors, i * 3);
      geo.setAttribute("color", new T.BufferAttribute(colors, 3));
      weights = new T.Points(
        geo,
        new T.PointsMaterial({
          size: 8,
          sizeAttenuation: false,
          vertexColors: true,
          transparent: true,
          depthWrite: false,
        }),
      );
      weights.matrixAutoUpdate = false;
      weights.matrix.copy(mesh.matrixWorld);
      weights.renderOrder = 10;
      group.add(weights);
      return;
    }
    if (!enabled) return;
    const byId = new Map(s.doc.objects.map((x) => [x.id, x]));
    const parents = ancestors(o, byId);
    const { frameStart: a, frameEnd: b, interp } = s.doc.settings;
    function local(obj: SceneObject, f: number) {
      const p = sampleObject(obj, f, interp, true);
      return new T.Matrix4().compose(
        new T.Vector3(...(p.position ?? obj.position)),
        new T.Quaternion().setFromEuler(new T.Euler(...(p.rotation ?? obj.rotation))),
        new T.Vector3(...(p.scale ?? obj.scale)),
      );
    }
    function world(f: number) {
      const m = local(o!, f);
      for (const parent of parents) m.premultiply(local(parent, f));
      return m;
    }
    if (s.motionPath) {
      const n = Math.min(240, Math.max(1, b - a));
      const points = Array.from({ length: n + 1 }, (_, i) =>
        new T.Vector3().setFromMatrixPosition(world(a + (i * (b - a)) / n)),
      );
      group.add(
        new T.Line(
          new T.BufferGeometry().setFromPoints(points),
          new T.LineBasicMaterial({ color: 0xffb74d, depthTest: false, transparent: true, depthWrite: false }),
        ),
      );
    }
    if (s.onion && o.geometryId && mesh && mesh.geometry.attributes.position) {
      for (const step of [-5, 5]) {
        const f = s.frame + step;
        if (f < a || f > b) continue;
        const ghost = new T.LineSegments(
          new T.WireframeGeometry(mesh.geometry),
          new T.LineBasicMaterial({
            color: step < 0 ? 0x51aaff : 0xff8855,
            transparent: true,
            opacity: 0.32,
            depthWrite: false,
          }),
        );
        ghost.matrixAutoUpdate = false;
        ghost.matrix.copy(world(f));
        group.add(ghost);
      }
    }
  }
  function weightColor(w: number) {
    return new T.Color().setHSL((1 - w) * 0.66, 1, 0.5);
  }
  return {
    clear,
    sync,
    paint(i: number, w: number) {
      if (!weights) return;
      const color = weights.geometry.getAttribute("color"),
        c = weightColor(w);
      color.setXYZ(i, c.r, c.g, c.b);
      color.needsUpdate = true;
    },
    invalidate() {
      stamp = "refresh";
    },
  };
}
