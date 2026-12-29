import { useState, useMemo, useEffect } from "react";
import { useLumen, startTrial, finishTrial } from "./store";
import { bounds, resizeAxis, align } from "./precision";
import { recipes, addGenerated, type Kind } from "./generator";
import { ReferencePlane } from "./Surface";
import type { Modifier, Doc, SceneObject, ViewAxis } from "./types";

function MeshChoice() {
  const s = useLumen();
  return (
    <select
      aria-label="Working mesh"
      className="lm-field"
      value={s.activeId ?? ""}
      onChange={(e) => s.selectOnly(e.target.value)}
    >
      <option disabled value="">
        Choose a mesh…
      </option>
      {s.doc.objects
        .filter((x) => x.geometryId)
        .map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
    </select>
  );
}
function Dimensions({ obj }: { obj: SceneObject }) {
  const s = useLumen(),
    unit = s.blueprintUnit ?? 1;
  const [uniform, lock] = useState(false),
    [target, pick] = useState(""),
    [offset, gap] = useState(0);
  const measured = useMemo(() => {
    try {
      return bounds(s.doc, obj);
    } catch {
      return null;
    }
  }, [s.doc, obj, s.revision]);
  const edit = (fn: (doc: Doc, o: SceneObject) => void) =>
    s.editDoc(
      (d) =>
        fn(
          d,
          d.objects.find((x) => x.id === obj.id)!,
        ),
      "Updated dimensions and alignment.",
    );
  if (!measured) return <p>Check the mesh or its modifiers.</p>;
  return (
    <>
      <div className="lm-block">
        <b>Dimensions</b>
        <label className="lm-row">
          Units
          <select
            aria-label="Drawing units"
            className="lm-field"
            value={unit}
            onChange={(e) => s.patchUi({ blueprintUnit: +e.target.value })}
          >
            {[
              ["Metres", 1],
              ["Centimetres", 100],
              ["Millimetres", 1000],
              ["Inches", 39.37007874],
            ].map(([k, v]) => (
              <option key={k} value={v}>
                {k}
              </option>
            ))}
          </select>
        </label>
        <label>
          <input type="checkbox" checked={uniform} onChange={() => lock(!uniform)} /> Keep proportions
        </label>
        {measured.size.map((v, i) => (
          <label key={i} className="lm-row">
            {"XYZ"[i]}
            <input
              type="number"
              className="lm-field"
              aria-label={"Dimension " + "XYZ"[i]}
              key={s.revision + "-" + unit}
              disabled={!v || obj.locked}
              defaultValue={+(unit * v).toFixed(5)}
              step="any"
              onKeyDown={(e) => {
                if (e.key === "Enter") e.currentTarget.blur();
              }}
              onBlur={(e) => {
                if (e.target.value === e.target.defaultValue) return;
                const next = Number(e.target.value) / unit;
                edit((doc, o) => resizeAxis(doc, o, i, next, uniform));
              }}
            />
          </label>
        ))}
        <small>Enter a size along a local axis, then press Enter. The cyan guides show the world bounds.</small>
      </div>
      <div className="lm-block">
        <b>Align world bounds</b>
        <select aria-label="Align to" className="lm-field" value={target} onChange={(e) => pick(e.target.value)}>
          <option value="">3D cursor</option>
          {s.doc.objects
            .filter((x) => x.id !== obj.id && x.geometryId)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
        <label className="lm-row">
          Offset
          <input className="lm-field" type="number" value={offset} onChange={(e) => gap(+e.target.value)} />
        </label>
        {["X", "Y", "Z"].map((a, i) => (
          <div key={a} className="lm-row">
            {a}
            {["Min", "Center", "Max"].map((label, j) => (
              <button
                key={label}
                className="lm-chip"
                aria-label={a + " " + label}
                onClick={() =>
                  edit((d, o) =>
                    align(
                      d,
                      o,
                      i,
                      j - 1,
                      d.objects.find((x) => x.id === target),
                      offset / unit,
                    ),
                  )
                }
              >
                {label}
              </button>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
export function RecipeControls({ mod }: { mod: Modifier }) {
  const s = useLumen(),
    r = mod.recipe!;
  return (
    <div className="lm-block">
      <b>{mod.name}</b>
      {(["count", "width", "height", "detail", "seed"] as const).map((k) => {
        const label =
          k === "count"
            ? { terrain: "Grid", vessel: "Sides", skyline: "Blocks per side", spiral: "Steps" }[r.kind]
            : k === "detail"
              ? { terrain: "Frequency", vessel: "Flutes", skyline: "Falloff", spiral: "Turns" }[r.kind]
              : k;
        const dimension = k === "width" || k === "height";
        const max = k === "count" ? (r.kind === "skyline" ? 32 : 64) : k === "seed" ? 360 : k === "detail" ? 16 : 20;
        return (
          <label className="recipe" key={k}>
            {label}
            <input
              type="range"
              aria-label={label}
              value={r[k]}
              min={k === "count" ? 3 : dimension ? 0.1 : k === "detail" ? 1 : 0}
              max={max}
              step={dimension ? 0.1 : 1}
              onChange={(e) => s.updateModifier(mod.id, { recipe: { ...r, [k]: +e.target.value } })}
            />
            <output>{r[k]}</output>
          </label>
        );
      })}
      <button
        className="lm-chip"
        onClick={() => s.updateModifier(mod.id, { recipe: { kind: r.kind, ...recipes[r.kind] } })}
      >
        Reset parameters
      </button>
    </div>
  );
}
function Generator() {
  const s = useLumen(),
    o = s.doc.objects.find((x) => x.id === s.activeId),
    mod = o?.modifiers.find((x) => x.recipe);
  function add(k: Kind) {
    let id = "";
    s.editDoc((d) => {
      id = addGenerated(d, k);
    }, "Created a parametric mesh at the cursor.");
    if (id) {
      s.selectOnly(id);
      s.patchUi({ mode: "object" });
    }
  }
  return (
    <>
      <div className="lm-block">
        <b>Lumen Generator</b>
        <p>Create at the cursor. Adjust the live result before converting it to editable geometry.</p>
        <div className="generators">
          {(Object.keys(recipes) as Kind[]).map((k, i) => (
            <button key={k} onClick={() => add(k)}>
              <svg viewBox="0 0 100 48" aria-hidden="true">
                {Array.from({ length: 9 }, (_, j) => (
                  <path
                    key={j}
                    fill="none"
                    stroke="currentColor"
                    opacity={0.45 + j * 0.06}
                    d={
                      i === 0
                        ? "M5 " +
                          (24 + j * 2) +
                          "L30 " +
                          (4 + j * 3) +
                          " L52 " +
                          (18 + j * 2) +
                          " L72 " +
                          (10 + j * 3) +
                          " L95 " +
                          (21 + j * 2)
                        : i === 1
                          ? "M" + (7 + 10 * j) + " 42v-" + (10 + ((j * 37) % 29)) + "h7V42Z"
                          : i === 2
                            ? "M" +
                              (39 + j * 2.75) +
                              " 5 C" +
                              (48 + j * 0.5) +
                              " 18 " +
                              (3 + j * 11.75) +
                              " 24 " +
                              (36 + j * 3.5) +
                              " 42"
                            : "M50 " + (41 - j * 4) + "l" + 37 * Math.sin(j * 0.92) + " -4v3L50 " + (44 - j * 4) + "Z"
                    }
                  />
                ))}
              </svg>
              {k}
            </button>
          ))}
        </div>
      </div>
      <MeshChoice />
      {mod && (
        <>
          <label className="lm-row">
            <input
              type="checkbox"
              checked={s.soloRecipe !== false}
              onChange={(e) => s.patchUi({ soloRecipe: e.target.checked })}
            />{" "}
            Preview alone until conversion
          </label>
          <RecipeControls mod={mod} />
          <button className="lm-chip on" disabled={!mod.enabled} onClick={() => s.applyModifierOp(mod.id)}>
            Convert to mesh
          </button>
        </>
      )}
      <button className="lm-chip" onClick={() => s.patchUi({ rightTab: "modify" })}>
        Modifier stack
      </button>
    </>
  );
}
export function Signature({ view }: { view: (axis: ViewAxis) => void }) {
  const s = useLumen(),
    o = s.doc.objects.find((x) => x.id === s.activeId);
  if (s.workspace === "generator") return <Generator />;
  if (s.workspace === "blueprint")
    return (
      <div className="studio">
        <div className="lm-block">
          <b>Lumen Blueprint</b>
          <MeshChoice />
          {(["front", "top", "right"] as const).map((v) => (
            <button key={v} className="lm-chip" onClick={() => view(v)}>
              {v}
            </button>
          ))}
          <label className="lm-row">
            <input type="checkbox" checked={s.snapGrid} onChange={() => s.patchUi({ snapGrid: !s.snapGrid })} /> Grid
            snap
            <select className="lm-field" value={s.gridSize} onChange={(e) => s.patchUi({ gridSize: +e.target.value })}>
              {[0.001, 0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10].map((v) => (
                <option key={v} value={v}>
                  {v} m
                </option>
              ))}
            </select>
          </label>
          <ReferencePlane />
        </div>
        {o?.geometryId && <Dimensions key={o.id} obj={o} />}
      </div>
    );
  return (
    <div className="lm-block">
      <b>Lumen Playground</b>
      {s.trial ? (
        <>
          <p>
            Working on a scene copy. Test a material, scrub motion or open Object → Physics to bake a simulation. Keep
            and Discard apply to the whole scene. Library saves and downloads stay separate.
          </p>
          <MeshChoice />
          <button
            className="lm-chip"
            onClick={() => s.patchUi({ playing: !s.playing, preview: true, timelineOpen: true })}
          >
            {s.playing ? "Pause" : "Play"}
          </button>
          <button
            className="lm-chip"
            onClick={() => s.patchUi({ playing: false, preview: false, frame: s.doc.settings.frameStart })}
          >
            Reset playback
          </button>
          <div>
            {(["solid", "material", "rendered"] as const).map((shading) => (
              <button
                key={shading}
                className={"lm-chip " + (s.shading === shading ? "on" : "")}
                onClick={() => s.patchUi({ shading })}
              >
                {shading}
              </button>
            ))}
          </div>
          <div>
            {(["studio", "warm", "cool"] as const).map((v) => (
              <button key={v} className="lm-chip" onClick={() => s.patchUi({ shading: "material", previewLight: v })}>
                {v}
              </button>
            ))}
          </div>
          <button className="lm-chip" onClick={() => s.patchUi({ rightTab: "material" })}>
            Test materials
          </button>
          <button className="lm-chip" onClick={() => s.patchUi({ rightTab: "props" })}>
            Physics settings
          </button>
        </>
      ) : (
        <>
          <p>Experiment on a temporary scene copy.</p>
          <button className="lm-chip on" onClick={startTrial}>
            Start playground
          </button>
        </>
      )}
    </div>
  );
}
export function TrialBar() {
  const s = useLumen();
  return (
    <div className="trialbar">
      <b>Playground copy</b>
      <button onClick={() => s.patchUi({ rightTab: "tools", workspace: "playground", sideOpen: true })}>
        Controls
      </button>
      <button onClick={() => finishTrial(false)}>Discard</button>
      <button onClick={() => finishTrial(true)}>Keep changes</button>
    </div>
  );
}
export function Lessons() {
  const s = useLumen();
  const [lesson, set] = useState<"form" | "motion">("form"),
    [id, track] = useState("");
  useEffect(
    () => () => {
      const state = useLumen.getState();
      if (id && state.isolated?.length === 1 && state.isolated[0] === id) state.patchUi({ isolated: null });
    },
    [id],
  );
  const obj = s.doc.objects.find((x) => x.id === id),
    m = obj?.geometryId ? s.doc.geometries[obj.geometryId].mesh : null;
  const form = lesson === "form",
    f = m?.faces.length ?? 0;
  const checks = form
    ? [
        !!obj,
        (s.mode === "edit" && s.elem === "face" && s.activeId === id && !!s.selFaces.length) || f > 6,
        f > 6,
        !!obj?.modifiers.some((m) => m.type === "bevel"),
      ]
    : [
        !!obj,
        !!obj?.keyframes.some((k) => k.frame === 1),
        !!obj?.keyframes.some((k) => k.frame === 25 && k.position?.[1] === 2),
        s.preview && s.frame > 1,
      ];
  const i = checks.indexOf(false);
  const text = form
    ? [
        "Add a practice cube.",
        "Click a face in the viewport to choose where to build.",
        "Extrude the selected face to add depth.",
        "Add a bevel to soften the corners.",
      ]
    : [
        "Add a practice cube.",
        "Record its starting pose at frame 1.",
        "Lift it two metres and record frame 25.",
        "Press Play to see the interpolated motion.",
      ];
  const labels = form
    ? ["Add practice cube", "Select top face", "Extrude 0.5 m", "Add bevel"]
    : ["Add practice cube", "Key start", "Lift and key", "Play lesson"];
  function step() {
    if (!obj) {
      s.addPrimitive("cube");
      const state = useLumen.getState();
      track(state.activeId!);
      s.patchUi({
        mode: form ? "edit" : "object",
        tool: "select",
        elem: "face",
        frame: 1,
        preview: false,
        playing: false,
        timelineOpen: !form,
        isolated: [state.activeId!],
      });
      return;
    }
    if (s.activeId !== id) s.selectOnly(id);
    if (form) {
      if (i === 1) {
        s.patchUi({ mode: "edit", elem: "face", tool: "select" });
        s.setElementSelection({ faces: [2] });
      }
      if (i === 2) s.applyExtrude(0.5);
      if (i === 3) {
        s.patchUi({ mode: "object", isolated: null });
        s.addModifier("bevel");
      }
    } else {
      if (i === 1) {
        s.patchUi({ frame: 1 });
        s.addKeyframe();
      }
      if (i === 2) {
        s.setTransform(id, { position: [0, 2, 0] });
        s.patchUi({ frame: 25 });
        s.addKeyframe();
      }
      if (i === 3) s.patchUi({ frame: 1, playing: true, preview: true, isolated: null });
    }
  }
  return (
    <div className="lm-block">
      <b>Lumen Learn</b>
      <select
        className="lm-field"
        aria-label="Guided lesson"
        value={lesson}
        onChange={(e) => {
          track("");
          set(e.target.value as typeof lesson);
          s.patchUi({ isolated: null, playing: false, preview: false });
        }}
      >
        <option value="form">Model a raised block</option>
        <option value="motion">Animate a lift</option>
      </select>
      {text.map((t, j) => (
        <p key={j} className={checks[j] ? "done" : i === j ? "" : "lm-muted"}>
          {checks[j] ? "✓" : j + 1} {t}
        </p>
      ))}
      {i < 0 ? (
        <b className="done">✓ Lesson complete</b>
      ) : (
        <button className="lm-chip on" onClick={step}>
          {labels[i]}
        </button>
      )}
      {obj && (
        <button
          className="lm-chip"
          onClick={() => {
            track("");
            s.patchUi({ isolated: null, playing: false, preview: false, mode: "object" });
          }}
        >
          Finish practice
        </button>
      )}
    </div>
  );
}
