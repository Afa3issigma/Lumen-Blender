import { voxelRemesh } from "./remesh";
import { useState } from "react";
import { switchDetail, layerAmount } from "./detail";
import { useLumen } from "./store";
import type { GeoAsset, SceneObject, Brush } from "./types";
type Preset = { brush: Brush; brushRadius: number; brushStrength: number; falloff: number };
export function Sculpt({ obj }: { obj: SceneObject }) {
  const s = useLumen(),
    asset = s.doc.geometries[obj.geometryId!];
  const [resolution, setResolution] = useState(24);
  const [name, rename] = useState("My brush");
  const [presets, setPresets] = useState<Record<string, Preset>>(() =>
    JSON.parse(localStorage.getItem("lumen.brushes") ?? "{}"),
  );
  if (!asset) return null;
  const edit = (fn: (a: GeoAsset) => void) =>
    s.editDoc((doc) => fn(doc.geometries[obj.geometryId!]), "Updated sculpt settings.");
  const layers = asset.layers ?? [],
    d = asset.detail;
  return (
    <div className="lm-block">
      <label className="lm-row">
        Falloff
        <input
          type="range"
          min=".25"
          max="4"
          step=".05"
          value={s.falloff}
          onChange={(e) => s.patchUi({ falloff: +e.target.value })}
        />
      </label>
      <input className="lm-field" value={name} aria-label="Brush name" onChange={(e) => rename(e.target.value)} />
      <button
        className="lm-chip"
        onClick={() => {
          const { brush, brushRadius, brushStrength, falloff } = s;
          const next = { ...presets, [name]: { brush, brushRadius, brushStrength, falloff } };
          try {
            localStorage.setItem("lumen.brushes", JSON.stringify(next));
            setPresets(next);
          } catch {
            s.setError("Brush storage unavailable.");
          }
        }}
      >
        Save brush
      </button>
      {Object.entries(presets).map(([k, p]) => (
        <button key={k} className="lm-chip" onClick={() => s.patchUi(p)}>
          {k}
        </button>
      ))}
      <label className="lm-row">
        Mirror axis
        <select
          className="lm-field"
          value={s.mirrorAxis}
          onChange={(e) => s.patchUi({ mirrorAxis: +e.target.value as 0 | 1 | 2 })}
        >
          {["X", "Y", "Z"].map((v, i) => (
            <option key={v} value={i}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <b>Mask</b>
      <div>
        {(["mask", "erase"] as const).map((b) => (
          <button key={b} className={"lm-chip " + (s.brush === b ? "on" : "")} onClick={() => s.patchUi({ brush: b })}>
            {b === "mask" ? "Paint mask" : "Erase mask"}
          </button>
        ))}
      </div>
      <button
        className="lm-chip"
        onClick={() =>
          edit((a) => {
            a.mesh.mask = Array.from({ length: a.mesh.pos.length / 3 }, (_, i) => 1 - (a.mesh.mask?.[i] ?? 0));
            a.rev++;
          })
        }
      >
        Invert mask
      </button>
      <button
        className="lm-chip"
        onClick={() =>
          edit((a) => {
            delete a.mesh.mask;
            a.rev++;
          })
        }
      >
        Clear mask
      </button>
      <p>
        <b>Detail</b> · {asset.mesh.pos.length / 3} vertices
      </p>
      {!d && !layers.length && !obj.skin && !obj.jointBinding && (
        <>
          <label className="lm-row">
            Voxels {resolution}
            <input type="range" min="6" max="56" value={resolution} onChange={(e) => setResolution(+e.target.value)} />
          </label>
          <button
            className="lm-chip"
            onClick={() => {
              if (
                window.confirm(
                  "Rebuild this closed mesh as quads? This replaces topology, UVs, masks and seams. Undo restores them.",
                )
              )
                s.editMesh((m) => voxelRemesh(m, resolution), "Rebuilt quad surface.");
            }}
          >
            Voxel remesh
          </button>
          <label className="lm-row">
            <input type="checkbox" checked={s.dynamic} onChange={() => s.patchUi({ dynamic: !s.dynamic })} /> Dynamic
            topology
          </label>
          <label className="lm-row">
            Edge size
            <input
              className="lm-field"
              type="number"
              min=".01"
              step=".01"
              value={s.detailSize}
              onChange={(e) => s.patchUi({ detailSize: Math.max(0.01, +e.target.value) })}
            />
          </label>
        </>
      )}
      {!layers.length && !obj.skin && !obj.jointBinding && (
        <button className="lm-chip" onClick={() => edit(switchDetail)}>
          {!d ? "Subdivide detail" : d.atFine ? "Edit coarse level" : "Edit fine level"}
        </button>
      )}
      {d && (
        <>
          <p>Return to fine detail before exporting. Commit keeps only the displayed level.</p>
          <button
            className="lm-chip"
            onClick={() =>
              edit((a) => {
                delete a.detail;
              })
            }
          >
            Commit current level
          </button>
        </>
      )}
      {!d && (
        <>
          <p>
            <b>Sculpt layers</b>
          </p>
          <button
            className="lm-chip"
            onClick={() =>
              edit((a) => {
                (a.layers ??= []).push({
                  name: "Layer " + (layers.length + 1),
                  delta: Array(a.mesh.pos.length).fill(0),
                  amount: 1,
                });
                a.activeLayer = layers.length;
              })
            }
          >
            Add layer
          </button>
          {layers.map((l, i) => (
            <div className="lm-row" key={i}>
              <button
                className={"lm-chip " + (asset.activeLayer === i ? "on" : "")}
                onClick={() =>
                  edit((a) => {
                    a.activeLayer = i;
                  })
                }
              >
                {l.name}
              </button>
              <input
                type="range"
                aria-label={l.name}
                min="0"
                max="1"
                step=".05"
                value={l.amount}
                onChange={(e) => edit((a) => layerAmount(a, i, +e.target.value))}
              />
            </div>
          ))}
          {!!layers.length && (
            <button
              className="lm-chip"
              onClick={() =>
                edit((a) => {
                  delete a.layers;
                  delete a.activeLayer;
                })
              }
            >
              Merge visible layers
            </button>
          )}
        </>
      )}
    </div>
  );
}
