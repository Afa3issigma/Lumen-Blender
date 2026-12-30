import { Retopo } from "./Retopo";
import { loft } from "./creation";
import { useState } from "react";
import { Vector3, Matrix4 } from "three";
import { useLumen } from "./store";
import { snapVertices } from "./snapVertices";
import { objectMatrixElements } from "./evaluate";
import { bridge, initialPath, slide, type GeoNode } from "./creation";
import { cutPlane, edgeKey } from "./mesh";
import type { Modifier, Vec3, SceneObject } from "./types";

function Triple({ value, onChange }: { value: Vec3; onChange: (v: Vec3) => void }) {
  return (
    <div className="lm-grid3">
      {value.map((n, i) => (
        <input
          key={i}
          className="lm-field"
          aria-label={"XYZ"[i]}
          type="number"
          step="0.1"
          value={n}
          onChange={(e) => {
            const p: Vec3 = [...value];
            p[i] = Number(e.target.value);
            onChange(p);
          }}
        />
      ))}
    </div>
  );
}

export function GeometryEditor({ mod }: { mod: Modifier }) {
  const s = useLumen(),
    nodes = mod.graph ?? [];
  const set = (patch: Partial<Modifier>) => s.updateModifier(mod.id, patch);
  const names = ["Original mesh", ...nodes.map((n, i) => i + 1 + " · " + n.kind)];
  const connection = (label: string, index: number, limit: number, change: (n: number) => void) => (
    <label className="lm-row">
      {label}
      <select className="lm-field" value={index} onChange={(e) => change(+e.target.value)}>
        {names.slice(0, limit).map((name, i) => (
          <option value={i} key={i}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <div className="lm-graph">
      {nodes.map((node, i) => {
        const update = (p: Partial<GeoNode>) => set({ graph: nodes.map((n, j) => (i === j ? { ...n, ...p } : n)) });
        return (
          <div key={i} className="lm-block">
            <b>{names[i + 1]}</b>
            {!["cube", "sphere", "path"].includes(node.kind) &&
              connection("Input", node.input, i + 1, (input) => update({ input }))}
            {node.kind === "join" && connection("With", node.second, i + 1, (second) => update({ second }))}
            {!["join", "translate"].includes(node.kind) && (
              <label className="lm-row">
                {
                  {
                    cube: "Size",
                    sphere: "Radius",
                    array: "Copies",
                    twist: "Radians",
                    noise: "Strength",
                    path: "Tube radius",
                    translate: "",
                    join: "",
                  }[node.kind]
                }
                <input
                  className="lm-field"
                  type="number"
                  step={node.kind === "array" ? 1 : 0.05}
                  value={node.value}
                  onChange={(e) => update({ value: +e.target.value })}
                />
              </label>
            )}
            {["array", "translate"].includes(node.kind) && (
              <Triple value={node.delta} onChange={(delta) => update({ delta })} />
            )}
            {node.kind === "path" &&
              (node.points ?? initialPath).map((v, j) => (
                <div key={j}>
                  {["Start", "Handle A", "Handle B", "End"][j]}
                  <Triple
                    value={v}
                    onChange={(p) => update({ points: (node.points ?? initialPath).map((v, k) => (k === j ? p : v)) })}
                  />
                </div>
              ))}
          </div>
        );
      })}
      <select
        className="lm-field"
        aria-label="Add geometry node"
        disabled={nodes.length >= 32}
        value=""
        onChange={(e) => {
          const kind = e.target.value as GeoNode["kind"];
          set({
            graph: [
              ...nodes,
              {
                kind,
                input: mod.output ?? 0,
                second: 0,
                value: kind === "array" ? 3 : kind === "path" || kind === "noise" ? 0.1 : 1,
                delta: [2.2, 0, 0],
              },
            ],
            output: nodes.length + 1,
          });
        }}
      >
        <option value="" disabled>
          Add geometry node…
        </option>
        {["cube", "sphere", "translate", "array", "twist", "noise", "join", "path"].map((k) => (
          <option key={k} value={k}>
            {k === "path" ? "Bézier path" : k}
          </option>
        ))}
      </select>
      {connection("Output", mod.output ?? 0, names.length, (output) => set({ output }))}
      {nodes.length > 0 && (
        <button
          className="lm-chip"
          onClick={() => set({ graph: nodes.slice(0, -1), output: Math.min(mod.output ?? 0, nodes.length - 1) })}
        >
          Remove last node
        </button>
      )}
    </div>
  );
}

export function Modeling({ obj }: { obj: SceneObject }) {
  const s = useLumen(),
    [target, setTarget] = useState(""),
    [ratio, setRatio] = useState(0.25),
    [twist, setTwist] = useState(0),
    [steps, sections] = useState(6),
    [bulge, profile] = useState(0),
    [axis, setAxis] = useState(0),
    [offset, setOffset] = useState(0),
    [unit, setUnit] = useState(1);
  const m = s.doc.geometries[obj.geometryId!]?.mesh;
  if (!m) return null;
  const mat = new Matrix4().fromArray(objectMatrixElements(obj, s.doc));
  const p = (i: number) => new Vector3().fromArray(m.pos, i * 3).applyMatrix4(mat);
  const distance =
    s.elem === "vert" && s.selVerts.length === 2
      ? p(s.selVerts[0]).distanceTo(p(s.selVerts[1]))
      : s.elem === "edge"
        ? s.selEdges.reduce((n, [a, b]) => n + p(a).distanceTo(p(b)), 0)
        : 0;
  return (
    <div className="lm-block">
      <label className="lm-row">
        Length {(distance * unit).toFixed(4)}
        <select className="lm-field" value={unit} onChange={(e) => setUnit(+e.target.value)}>
          {[
            [1, "m"],
            [100, "cm"],
            [1000, "mm"],
            [39.37007874, "in"],
          ].map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <small>Two vertices or selected edges · 1 unit = 1 m</small>
      {s.elem === "vert" && (
        <details>
          <summary>Surface snap</summary>
          <select
            className="lm-field"
            aria-label="Snap surface"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
          >
            <option value="">Choose a surface</option>
            {s.doc.objects
              .filter((o) => o.id !== obj.id && o.geometryId)
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
          <button
            className="lm-chip"
            disabled={!target || !s.selVerts.length}
            onClick={() =>
              s.editMesh((m) => snapVertices(s.doc, obj, m, target, s.selVerts), "Snapped vertices to surface.")
            }
          >
            Snap selected vertices
          </button>
        </details>
      )}
      <Retopo key={obj.id} obj={obj} />
      {s.elem === "edge" && (
        <>
          <label className="lm-row">
            Slide {Math.round(ratio * 100)}%
            <input
              type="range"
              min="-.95"
              max=".95"
              step=".01"
              value={ratio}
              onChange={(e) => setRatio(+e.target.value)}
            />
          </label>
          <button className="lm-chip" onClick={() => s.editMesh((m) => slide(m, s.selEdges, ratio), "Slid edges.")}>
            Slide edges
          </button>
          <label className="lm-row">
            Twist
            <input
              className="lm-field"
              type="number"
              value={twist}
              onChange={(e) => setTwist(Math.trunc(+e.target.value))}
            />
          </label>
          <button className="lm-chip" onClick={() => s.editMesh((m) => bridge(m, s.selEdges, twist), "Bridged loops.")}>
            Bridge loops
          </button>
          <details>
            <summary>Loft between loops</summary>
            <p>Choose two equal boundary loops. Twist adjusts their alignment.</p>
            <label className="lm-row">
              Sections
              <input type="number" min="1" max="48" value={steps} onChange={(e) => sections(+e.target.value)} />
            </label>
            <label className="lm-row">
              Bulge {Math.round(bulge * 100)}%
              <input
                type="range"
                min="-.95"
                max=".95"
                step=".01"
                value={bulge}
                onChange={(e) => profile(+e.target.value)}
              />
            </label>
            <button
              className="lm-chip"
              onClick={() => s.editMesh((m) => loft(m, s.selEdges, twist, steps, bulge), "Lofted boundary loops.")}
            >
              Create loft
            </button>
          </details>
          {[true, false].map((mark) => (
            <button
              className="lm-chip"
              key={String(mark)}
              onClick={() =>
                s.editMesh((m) => {
                  const seams = new Set(m.seams);
                  for (const e of s.selEdges) mark ? seams.add(edgeKey(...e)) : seams.delete(edgeKey(...e));
                  return { ...m, seams: [...seams] };
                }, "Updated UV seams.")
              }
            >
              {mark ? "Mark seam" : "Clear seam"}
            </button>
          ))}
        </>
      )}
      <label className="lm-row">
        Cut
        <select className="lm-field" value={axis} onChange={(e) => setAxis(+e.target.value)}>
          {["X", "Y", "Z"].map((a, i) => (
            <option key={a} value={i}>
              {a}
            </option>
          ))}
        </select>
        <input
          className="lm-field"
          type="number"
          step=".01"
          value={offset}
          onChange={(e) => setOffset(+e.target.value)}
        />
      </label>
      <button
        className="lm-chip"
        onClick={() =>
          s.editMesh((m) => {
            const n: Vec3 = [0, 0, 0],
              p: Vec3 = [0, 0, 0];
            n[axis] = 1;
            p[axis] = offset;
            const result = cutPlane(m, p, n);
            if (result.faces.length === m.faces.length) throw Error("The plane misses the mesh.");
            return result;
          }, "Cut along local axis.")
        }
      >
        Precision plane cut
      </button>
    </div>
  );
}
