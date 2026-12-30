import { useEffect, useRef, useState } from "react";
import * as T from "three";
import { useLumen } from "./store";
import { attachMaps, materialFor } from "./io";
export function MaterialBrowser() {
  const s = useLumen(),
    [query, search] = useState(""),
    [preview, pick] = useState(""),
    [error, report] = useState("");
  const ref = useRef<HTMLCanvasElement>(null);
  const results = s.doc.materials.filter((m) => m.name.toLowerCase().includes(query.toLowerCase().trim()));
  const selected = results.find((m) => m.id === preview) ?? results[0];
  useEffect(() => {
    report("");
    if (!selected || !ref.current) return;
    const gl = new T.WebGLRenderer({ canvas: ref.current, antialias: true });
    const scene = new T.Scene(),
      camera = new T.PerspectiveCamera(36, 1, 0.1, 10);
    camera.position.z = 3.6;
    scene.background = new T.Color("#202020");
    const mat = materialFor(s.doc, { materialId: selected.id });
    const sphere = new T.SphereGeometry(1, 48, 32);
    scene.add(new T.Mesh(sphere, mat), new T.HemisphereLight(0xffffff, 0x999999, 1.5));
    for (const [x, y, z, power] of [
      [2, 3, 3, 3],
      [-3, 1, -1, 4],
    ]) {
      const light = new T.DirectionalLight(0xffffff, power);
      light.position.set(x, y, z);
      scene.add(light);
    }
    let disposed = false;
    function clean() {
      for (const value of Object.values(mat)) if (value instanceof T.Texture) value.dispose();
      mat.dispose();
    }
    attachMaps(mat, selected, new T.TextureLoader())
      .then(() => {
        if (!disposed) gl.render(scene, camera);
      })
      .catch(() => {
        if (!disposed) report("Reattach the missing texture to preview.");
      })
      .finally(() => {
        if (disposed) clean();
      });
    return () => {
      disposed = true;
      sphere.dispose();
      clean();
      gl.dispose();
    };
  }, [selected]);
  return (
    <>
      <h3>Project materials</h3>
      <input
        aria-label="Search materials"
        className="lm-field"
        placeholder="Search materials"
        value={query}
        onChange={(e) => search(e.target.value)}
      />
      {selected ? (
        <div className="lm-block">
          <select
            aria-label="Preview material"
            className="lm-field"
            value={selected.id}
            onChange={(e) => pick(e.target.value)}
          >
            {results.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <div className="lm-row">
            <canvas ref={ref} width={144} height={144} style={{ width: 94, height: 94 }} />
            <div>
              Roughness {selected.roughness.toFixed(2)}
              <br />
              Metal {selected.metalness.toFixed(2)}
              <br />
              <button className="lm-chip" onClick={() => s.assignMaterial(selected.id)}>
                Assign material
              </button>
            </div>
          </div>
          {error}
        </div>
      ) : (
        <p>No matching materials.</p>
      )}
      <button className="lm-chip" onClick={s.newMaterial}>
        New material
      </button>
    </>
  );
}
