import { useEffect, useState, useRef } from "react";
import { useLumen } from "./store";
import { uid, type SceneObject } from "./types";
export function Retopo({ obj }: { obj: SceneObject }) {
  const [target, set] = useState(1500),
    [busy, working] = useState(false);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  function stop() {
    worker.current?.terminate();
    worker.current = null;
    working(false);
  }
  function run() {
    const s = useLumen.getState(),
      w = new Worker(new URL("./retopo.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    working(true);
    w.onerror = (e) => {
      stop();
      s.setError(e.message);
    };
    w.onmessage = ({ data }) => {
      if (worker.current !== w) return;
      stop();
      if (data.error) return s.setError(data.error);
      if (useLumen.getState().revision !== s.revision) return s.setError("Scene changed. Run retopology again.");
      const id = uid("obj"),
        geometryId = uid("geo");
      s.editDoc(
        (doc) => {
          doc.geometries[geometryId] = { mesh: data.mesh, rev: 1 };
          doc.objects.push({
            id,
            geometryId,
            kind: "mesh",
            name: obj.name + " · Quads",
            parentId: obj.parentId,
            materialId: obj.materialId,
            position: [...obj.position],
            rotation: [...obj.rotation],
            scale: [...obj.scale],
            smooth: true,
            visible: true,
            locked: false,
            modifiers: [],
            keyframes: [],
          });
        },
        "Created " + data.mesh.faces.length + " quads. Exit isolation to see the source.",
      );
      s.selectOnly(id);
      s.patchUi({ isolated: [id], mode: "object" });
    };
    w.postMessage({ mesh: s.doc.geometries[obj.geometryId!].mesh, target });
  }
  return (
    <details>
      <summary>Auto retopology</summary>
      <p>
        Rebuild a closed base mesh as an isolated quad copy. UVs, rigging and modifiers stay on the source. Thin details
        may disappear.
      </p>
      <label className="lm-row">
        Target quads
        <input type="number" min="250" max="18000" step="50" value={target} onChange={(e) => set(+e.target.value)} />
      </label>
      <button className="lm-chip" onClick={busy ? stop : run}>
        {busy ? "Cancel rebuild" : "Build quad copy"}
      </button>
    </details>
  );
}
