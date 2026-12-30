import { applyPose, importPoses, exportPoses } from "./poses";
import { fur, generated } from "./effects";
import { objectMatrixElements } from "./evaluate";
import { useState, useEffect, useRef } from "react";
import { useLumen } from "./store";
import { uid, type Vec3, type Bone, type SceneObject, type Doc, type BodySettings } from "./types";
import { transferSkin, follow, solveIK, mirrorRig, retarget, installBake } from "./motion";
import { limitRotation } from "./anim";
import { idbSet, idbGet } from "./io";
function XYZ({ v, label, change }: { v: Vec3; label: string; change: (v: Vec3) => void }) {
  return (
    <div>
      <small>{label}</small>
      <div className="lm-row">
        {v.map((n, i) => (
          <input
            className="lm-field"
            key={i}
            aria-label={label + " " + "XYZ"[i]}
            type="number"
            step=".1"
            value={n}
            onChange={(e) => {
              const a: Vec3 = [...v];
              a[i] = +e.target.value;
              change(a);
            }}
          />
        ))}
      </div>
    </div>
  );
}
type Edit = (fn: (o: SceneObject, d: Doc) => void, status?: string) => void;
type Props = { o: SceneObject; edit: Edit };
export function MotionTools({ o }: { o: SceneObject }) {
  const s = useLumen(),
    [target, pick] = useState("");
  const edit: Edit = (fn, status) =>
    s.editDoc((d) => {
      if (o.locked) throw Error("Unlock the object first.");
      fn(
        d.objects.find((x) => x.id === o.id)!,
        d,
      );
    }, status);
  return (
    <div className="motion-tools">
      {o.bones?.length ? <Rig o={o} edit={edit} /> : null}
      {o.geometryId && !o.skin && !o.jointBinding && s.doc.objects.some((x) => x.skin || x.jointBinding) && (
        <details className="lm-fold">
          <summary>Clothing weights</summary>
          <p>Use matching rest transforms. Weights interpolate from the closest triangle.</p>
          {s.doc.objects
            .filter((x) => x.skin || x.jointBinding)
            .map((x) => (
              <button
                key={x.id}
                className="lm-chip"
                onClick={() => edit((m, d) => transferSkin(d, x, m), "Transferred skin weights.")}
              >
                Transfer from {x.name}
              </button>
            ))}
        </details>
      )}
      {o.geometryId && (
        <>
          <Physics o={o} edit={edit} />
          <details className="lm-fold">
            <summary>Shape keys</summary>
            <p>Capture the difference from another mesh with matching vertex order. Use Keyframe to record sliders.</p>
            <select
              aria-label="Capture shape"
              className="lm-field"
              value=""
              onChange={(e) =>
                edit((m, d) => {
                  const src = d.objects.find((x) => x.id === e.target.value)!;
                  const base = d.geometries[m.geometryId!].mesh,
                    other = d.geometries[src.geometryId!].mesh;
                  if (
                    m.cache ||
                    other.pos.length !== base.pos.length ||
                    JSON.stringify(other.faces) !== JSON.stringify(base.faces)
                  )
                    throw Error("Clear the cache and use matching topology.");
                  (m.shapes ??= []).push({
                    id: uid("shape"),
                    name: src.name,
                    weight: 0,
                    delta: other.pos.map((v, i) => v - base.pos[i]),
                  });
                })
              }
            >
              <option disabled value="">
                Capture from…
              </option>
              {s.doc.objects
                .filter((x) => x.id !== o.id && x.geometryId)
                .map((x) => (
                  <option value={x.id} key={x.id}>
                    {x.name}
                  </option>
                ))}
            </select>
            {o.shapes?.map((x, i) => (
              <div key={x.id}>
                {x.name} {Math.round(x.weight * 100)}%
                <input
                  aria-label={x.name}
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={x.weight}
                  onChange={(e) =>
                    edit((m) => {
                      m.shapes![i].weight = +e.target.value;
                    })
                  }
                />
                <button
                  className="lm-chip"
                  onClick={() =>
                    edit((m) => {
                      m.shapes!.splice(i, 1);
                    })
                  }
                >
                  Remove
                </button>
              </div>
            ))}
          </details>
        </>
      )}
      <details className="lm-fold">
        <summary>Bake constraints</summary>
        <select aria-label="Motion target" className="lm-field" value={target} onChange={(e) => pick(e.target.value)}>
          <option value="">Target…</option>
          {s.doc.objects
            .filter((x) => x.id !== o.id && !x.parentId)
            .map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
        </select>
        {(["copy", "aim", "path"] as const).map((mode, i) => (
          <button
            key={mode}
            className="lm-chip"
            disabled={!target}
            onClick={() =>
              edit(
                (m, d) =>
                  follow(
                    m,
                    d.objects.find((x) => x.id === target)!,
                    d,
                    mode,
                  ),
                "Baked constraint to a new clip.",
              )
            }
          >
            {["Copy position", "Track −Z", "Follow Bézier path"][i]}
          </button>
        ))}
        <p>Uses unparented objects. Path follows the first path node before downstream modifiers.</p>
      </details>
    </div>
  );
}
function Rig({ o, edit }: Props) {
  const s = useLumen(),
    [index, select] = useState(0),
    [goal, setGoal] = useState<Vec3>([1, 1, 0]),
    [depth, chain] = useState(2),
    [usePole, enablePole] = useState(false),
    [pole, setPole] = useState<Vec3>([0, 0, 1]),
    [name, rename] = useState("Pose 1"),
    [strength, blend] = useState(100),
    [tail, point] = useState<Vec3>([1, 0, 0]);
  const [library, load] = useState<{ name: string; bones: Bone[] }[]>([]);
  useEffect(() => {
    idbGet<typeof library>("skeletons")
      .then((v) => load(v ?? []))
      .catch(() => s.setError("Skeleton storage unavailable."));
  }, []);
  const b = o.bones![index] ?? o.bones![0];
  const limits = b.limits;
  function change(fn: (bone: Bone) => void) {
    edit((m) => fn(m.bones!.find((v) => v.id === b.id)!));
  }
  return (
    <details className="lm-fold" open>
      <summary>Rig & poses</summary>
      <select className="lm-field" aria-label="IK tip" value={b.id} onChange={(e) => select(e.target.selectedIndex)}>
        {o.bones!.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
      <XYZ label="IK target · rig space" v={goal} change={setGoal} />
      <label>
        Chain{" "}
        <input
          type="number"
          disabled={usePole}
          value={usePole ? 2 : depth}
          onChange={(e) => chain(Math.max(1, Math.min(32, Math.round(+e.target.value))))}
        />
      </label>
      <label className="lm-row">
        <input type="checkbox" checked={usePole} onChange={(e) => enablePole(e.target.checked)} />
        Two-bone pole target
      </label>
      {usePole && <XYZ label="Pole · rig space" v={pole} change={setPole} />}
      <button
        className="lm-chip"
        onClick={() => {
          let distance = 0;
          edit((m) => {
            distance = solveIK(m.bones!, b.id, goal, usePole ? 2 : depth, usePole ? pole : undefined);
          });
          if (!useLumen.getState().errorText) s.setStatus("IK tip distance " + distance.toFixed(4));
        }}
      >
        Solve IK
      </button>
      <label className="lm-row">
        <input
          type="checkbox"
          checked={!!limits}
          onChange={(e) =>
            change((x) => {
              x.limits = e.target.checked
                ? { min: [-Math.PI, -Math.PI, -Math.PI], max: [Math.PI, Math.PI, Math.PI] }
                : undefined;
            })
          }
        />{" "}
        Rotation limits
      </label>
      {limits &&
        (["min", "max"] as const).map((k) => (
          <XYZ
            key={k}
            label={k + " radians"}
            v={limits[k]}
            change={(v) =>
              change((x) => {
                x.limits![k] = v;
                if (x.limits!.min.some((n, i) => n > x.limits!.max[i])) throw Error("Minimum exceeds maximum.");
                x.rotation = limitRotation(x.rotation, x.limits);
              })
            }
          />
        ))}
      <input
        className="lm-field"
        aria-label="Pose or bone name"
        value={name}
        onChange={(e) => rename(e.target.value)}
      />
      <button
        className="lm-chip"
        onClick={() =>
          edit((m) => {
            if (!name.trim() || m.poses?.some((p) => p.name === name)) throw Error("Choose a unique pose name.");
            (m.poses ??= []).push({
              name,
              rotations: Object.fromEntries(m.bones!.map((x) => [x.id, [...x.rotation] as Vec3])),
            });
          })
        }
      >
        Save pose
      </button>
      <div>
        <label className="lm-chip">Import poses
          <input hidden type="file" accept=".json" onChange={async e=>{
            const file=e.target.files?.[0];
            e.target.value="";
            if(!file) return;
            try {
              if(file.size>4000000) throw Error("Choose a library under 4 MB.");
              const text=await file.text();
              if(useLumen.getState().doc!==s.doc) throw Error("Scene changed. Import again.");
              edit(m=>importPoses(m,text),"Imported pose library.");
            } catch(err) { s.setError(String(err)); }
          }}/>
        </label>
        <button className="lm-chip" disabled={!o.poses?.length} onClick={()=>{
          try {
            const a=document.createElement("a");
            a.href=URL.createObjectURL(new Blob([exportPoses(o)],{type:"application/json"}));
            a.download="lumen-poses.json";
            a.click();
            setTimeout(()=>URL.revokeObjectURL(a.href),3000);
          } catch(err) { s.setError(String(err)); }
        }}>Export poses</button>
      </div>
      {!!o.poses?.length && <label className="lm-row">Blend {strength}%
        <input type="range" min="1" max="100" value={strength} onChange={e=>blend(+e.target.value)}/>
      </label>}
      {o.poses?.map((p, i) => (
        <div key={p.name}>
          <button
            className="lm-chip"
            onClick={() =>
              edit((m) => {
                applyPose(m,p,strength/100);
              })
            }
          >
            {p.name}
          </button>
          <button
            className="lm-chip"
            onClick={() =>
              edit((m) => {
                m.poses!.splice(i, 1);
              })
            }
          >
            Remove
          </button>
        </div>
      ))}
      <details>
        <summary>Skeleton tools</summary>
        <XYZ label="New bone offset" v={tail} change={point} />
        <button
          className="lm-chip"
          onClick={() =>
            edit((m) => {
              if (!name.trim() || m.bones!.some((x) => x.name === name) || !Math.hypot(...tail))
                throw Error("Enter a unique name and nonzero offset.");
              m.bones!.push({
                id: uid("bone"),
                name,
                parentId: b.id,
                head: [...b.tail],
                tail: tail.map((v, i) => v + b.tail[i]) as Vec3,
                rotation: [0, 0, 0],
              });
            })
          }
        >
          Add child bone
        </button>
        <button className="lm-chip" onClick={() => edit((m) => mirrorRig(m.bones!, b.id))}>
          Mirror branch X
        </button>
        <button
          className="lm-chip"
          onClick={async () => {
            try {
              const list = [...library.filter((v) => v.name !== name), { name, bones: structuredClone(o.bones!) }];
              await idbSet("skeletons", list);
              load(list);
            } catch {
              s.setError("Cannot save skeleton.");
            }
          }}
        >
          Save template
        </button>
        {library.map((t) => (
          <button
            key={t.name}
            className="lm-chip"
            onClick={() =>
              edit((m, d) => {
                const ids = new Map(t.bones.map((x) => [x.id, uid("bone")]));
                d.objects.push({
                  ...m,
                  id: uid("rig"),
                  name: t.name,
                  position: [...d.cursor],
                  poses: [],
                  clipName: undefined,
                  otherClips: [],
                  keyframes: [],
                  bones: structuredClone(t.bones).map((x) => ({
                    ...x,
                    id: ids.get(x.id)!,
                    parentId: x.parentId ? ids.get(x.parentId)! : null,
                  })),
                });
              }, "Added skeleton at cursor.")
            }
          >
            Add {t.name}
          </button>
        ))}
        {s.doc.objects
          .filter((x) => x.id !== o.id && x.bones?.length)
          .map((x) => (
            <button
              key={x.id}
              className="lm-chip"
              onClick={() => edit((m) => retarget(x, m), "Copied matching bone tracks to a new clip.")}
            >
              Retarget from {x.name}
            </button>
          ))}
      </details>
    </details>
  );
}
function Physics({ o, edit }: Props) {
  const s = useLumen(),
    cfg = o.body,
    settings = s.doc.settings;
  const worker = useRef<Worker | null>(null),
    [busy, running] = useState(false);
  useEffect(() => () => worker.current?.terminate(), []);
  function stop() {
    worker.current?.terminate();
    worker.current = null;
    running(false);
  }
  const [count, amount] = useState(64),
    [radius, resize] = useState(0.07),
    [seed, setSeed] = useState(7),
    [velocity, speed] = useState<Vec3>([0, 2, 0]),
    [length, grow] = useState(0.3);
  function bake(effect?: "burst" | "fluid") {
    const w = new Worker(new URL("./physics.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    running(true);
    w.onerror = (e) => {
      stop();
      s.setError(e.message || "Simulation worker failed.");
    };
    w.onmessage = (e) => {
      stop();
      if (e.data.error) {
        s.setError(e.data.error);
        return;
      }
      if (useLumen.getState().revision !== s.revision) {
        s.setError("Scene changed during bake. Run again.");
        return;
      }
      s.editDoc((d) => {
        if (e.data.effect)
          generated(d, o, effect === "fluid" ? "Fluid" : "Particles", e.data.effect.mesh, e.data.effect.frames);
        else installBake(d, e.data.results);
      }, "Baked simulation. Scrub to preview.");
      s.patchUi({ timelineOpen: true, playing: false, preview: true, frame: settings.frameStart, mode: "object" });
    };
    const origin = objectMatrixElements(o, s.doc).slice(12, 15);
    w.postMessage(
      effect ? { settings, emitter: { fluid: effect === "fluid", count, radius, velocity, seed, origin } } : s.doc,
    );
  }
  function update(patch: Partial<BodySettings>) {
    edit((x) => Object.assign(x.body!, patch));
  }
  return (
    <>
      <details className="lm-fold">
        <summary>Physics</summary>
        <select
          aria-label="Physics body"
          className="lm-field"
          value={cfg?.type ?? ""}
          onChange={(e) =>
            edit((x) => {
              x.body = e.target.value
                ? { type: e.target.value as BodySettings["type"], mass: 1, bounce: 0.25, velocity: [0, 0, 0] }
                : undefined;
            })
          }
        >
          <option value="">Off</option>
          <option value="box">Rigid box</option>
          <option value="sphere">Rigid sphere</option>
          <option value="static">Static box</option>
          <option value="cloth">Cloth</option>
          <option value="soft">Soft body</option>
        </select>
        {cfg && (
          <>
            {cfg.type !== "static" && (
              <>
                <label className="lm-row">
                  Mass{" "}
                  <input
                    type="number"
                    step=".1"
                    value={cfg.mass}
                    onChange={(e) => update({ mass: Math.max(0.01, +e.target.value) })}
                  />
                </label>
                <XYZ label="Initial velocity" v={cfg.velocity} change={(velocity) => update({ velocity })} />
                {cfg.type === "soft" || cfg.type === "cloth" ? (
                  <button className="lm-chip" onClick={() => update({ pins: s.selVerts.slice() })}>
                    Pin selected vertices ({cfg.pins?.length ?? 0})
                  </button>
                ) : (
                  <select
                    className="lm-field"
                    aria-label="Tether"
                    value={cfg.tether ?? ""}
                    onChange={(e) => update({ tether: e.target.value })}
                  >
                    <option value="">No tether</option>
                    {s.doc.objects
                      .filter((x) => x !== o && x.body && ["sphere", "box", "static"].includes(x.body.type))
                      .map((x) => (
                        <option key={x.id} value={x.id}>
                          {x.name}
                        </option>
                      ))}
                  </select>
                )}
              </>
            )}
            <label className="lm-row">
              Bounce{" "}
              <input
                type="range"
                min="0"
                max="1"
                step=".05"
                value={cfg.bounce}
                onChange={(e) => update({ bounce: +e.target.value })}
              />
            </label>
          </>
        )}
        <p>
          World · base meshes only. Floor and rigid colliders affect all bodies. Use Edit → Vert to select cloth pins.
        </p>
        {(["gravity", "floor"] as const).map((k) => (
          <label key={k} className="lm-row">
            {k}
            <input
              type="number"
              step=".1"
              value={settings[k] ?? (k === "floor" ? 0 : -9.81)}
              onChange={(e) =>
                edit((_, d) => {
                  d.settings[k] = +e.target.value;
                })
              }
            />
          </label>
        ))}
        <XYZ
          label="Wind acceleration"
          v={settings.wind ?? [0, 0, 0]}
          change={(wind) =>
            edit((_, d) => {
              d.settings.wind = wind;
            })
          }
        />
        {cfg && (
          <>
            <button className="lm-chip on" onClick={busy ? stop : () => bake()}>
              {busy ? "Cancel bake" : "Bake simulation"}
            </button>
            <p>
              Rigid motion creates a new clip. Baking replaces cloth and soft caches. Stay on this panel until complete.
            </p>
          </>
        )}
        {o.cache && (
          <button className="lm-chip" onClick={() => edit((m) => delete m.cache)}>
            Clear cache · {o.cache.frames.length} frames
          </button>
        )}
      </details>
      <details className="lm-fold">
        <summary>Particles & fur</summary>
        <label className="lm-row">
          Count
          <input
            type="number"
            value={count}
            onChange={(e) => amount(Math.min(5000, Math.max(1, Math.round(+e.target.value))))}
          />
        </label>
        <label className="lm-row">
          Radius
          <input type="number" step=".01" value={radius} onChange={(e) => resize(Math.max(0.001, +e.target.value))} />
        </label>
        <label className="lm-row">
          Seed
          <input type="number" value={seed} onChange={(e) => setSeed(Math.round(+e.target.value))} />
        </label>
        <XYZ label="Launch velocity" v={velocity} change={speed} />
        <p>
          Launch from the object origin with world gravity, wind and floor. Up to 216 particles, radius ≥ 0.01. Each
          bake adds a separate cached mesh.
        </p>
        {busy ? (
          <button className="lm-chip" onClick={stop}>
            Cancel bake
          </button>
        ) : (
          <>
            <button className="lm-chip" onClick={() => bake("burst")}>
              Bake burst
            </button>
            <button className="lm-chip" onClick={() => bake("fluid")}>
              Bake fluid
            </button>
          </>
        )}
        <label className="lm-row">
          Strand length
          <input type="number" step=".05" value={length} onChange={(e) => grow(Math.max(0.01, +e.target.value))} />
        </label>
        <button
          className="lm-chip"
          onClick={() =>
            edit((m, d) => {
              generated(d, m, "Fur", fur(d.geometries[m.geometryId!].mesh, count, length, radius, seed));
            }, "Created tapered strands on the base mesh.")
          }
        >
          Generate fur mesh
        </button>
      </details>
    </>
  );
}
