import { changeRate } from "./tracks";
import { exportGLTF } from "./io";
import { useEffect, useRef, useState } from "react";
import { Play, Pause } from "lucide-react";
import { useLumen } from "./store";
import { sampleObject } from "./anim";
import { moveKeys, applyPose, newClip, sequence, type Strip } from "./motion";
import type { Keyframe, SceneObject, Interp } from "./types";

export function Timeline() {
  const s = useLumen(),
    o = s.doc.objects.find((x) => x.id === s.activeId);
  const choices=[...new Set(s.doc.objects.flatMap(x=>[...(x.keyframes.length||x.clipName?[x.clipName??"Timeline"]:[]),...x.otherClips?.map(c=>c.name)??[]]))];
  const current=s.doc.objects.find(x=>x.keyframes.length&&x.clipName)?.clipName??o?.clipName??choices[0];
  const { frameStart: a, frameEnd: b, fps, interp } = s.doc.settings;
  useEffect(()=>{
    const mobile=window.matchMedia("(max-width: 860px)")
    const changed=()=>{if(mobile.matches)useLumen.getState().patchUi({sideOpen:false})}
    mobile.addEventListener("change",changed)
    return ()=>mobile.removeEventListener("change",changed)
  },[])
  const [tab, view] = useState("Dope sheet");
  const audio = useRef<HTMLAudioElement>(null);
  const [url, load] = useState("");
  useEffect(
    () => () => {
      if (url) URL.revokeObjectURL(url);
    },
    [url],
  );
  useEffect(() => {
    const el = audio.current;
    if (!el || !url) return;
    const time = (s.frame - a) / fps;
    el.playbackRate = s.speed;
    if (!s.playing) el.pause();
    if (!s.playing || Math.abs(el.currentTime - time) > 0.12) el.currentTime = time;
    if (s.playing && el.paused && (!el.duration || time < el.duration))
      el.play().catch((e) => {
        if (e.name !== "AbortError") {
          s.setError("Audio playback unavailable. Choose a supported file.");
          load("");
        }
      });
  }, [s.frame, s.playing, url, s.speed, fps, a]);
  const seek = (frame: number) => s.patchUi({ playing: false, preview: true, frame: Math.max(a, Math.min(b, frame)) });
  function setting(field: "fps" | "frameEnd", v: number) {
    const value = Math.max(field === "fps" ? 1 : a + 1, Math.min(field === "fps" ? 240 : 100000, Math.round(v)));
    s.editDoc((d) => {
      if (field === "fps") changeRate(d, value);
      else d.settings.frameEnd = value;
    });
    if (field === "fps" && useLumen.getState().doc.settings.fps === value)
      s.patchUi({ playing: false, frame: 1 + ((s.frame - 1) * value) / fps });
    if (field === "frameEnd" && value < s.frame) seek(value);
  }
  return (
    <div className="lm-time motion">
      <div className="lm-time-bar">
        <button
          className="lm-iconbtn"
          aria-label={s.playing ? "Pause" : "Play"}
          onClick={() =>
            s.patchUi({ playing: !s.playing, preview: true, frame: !s.playing && s.frame >= b ? a : s.frame })
          }
        >
          {s.playing ? <Pause size={14} /> : <Play size={14} />}
        </button>
        <input
          type="number"
          aria-label="Frame"
          step="any"
          value={s.frame}
          min={a}
          max={b}
          onChange={(e) => seek(+e.target.value)}
        />
        <input
          style={{ flex: 1 }}
          aria-label="Scrub"
          type="range"
          min={a}
          max={b}
          value={s.frame}
          onChange={(e) => seek(+e.target.value)}
        />
        {s.preview || s.playing ? (
          <>
            <button onClick={() => s.patchUi({ preview: false, playing: false })}>Exit preview</button>
            <button
              disabled={!o || o.locked}
              onClick={() =>
                s.editDoc(
                  (d) =>
                    applyPose(
                      d.objects.find((x) => x.id === o!.id)!,
                      s.frame,
                      d,
                    ),
                  "Copied preview to edit pose.",
                )
              }
            >
              Use pose
            </button>
          </>
        ) : (
          <button onClick={s.addKeyframe}>Keyframe</button>
        )}
        <button onClick={() => s.deleteKeyframe()}>Delete key</button>
        <select aria-label="Playback speed" value={s.speed} onChange={(e) => s.patchUi({ speed: +e.target.value })}>
          {[0.25, 0.5, 1, 1.5, 2, 4].map((n) => (
            <option key={n} value={n}>
              {n}×
            </option>
          ))}
        </select>
        <label>
          <input type="checkbox" checked={s.loopAnim} onChange={(e) => s.patchUi({ loopAnim: e.target.checked })} />{" "}
          Loop
        </label>
      </div>
      <div className="lm-time-bar">
        {choices.length>0 && (
          <label>Clip <select
            aria-label="Animation clip"
            value={current}
            title="Switch scene clips. Select an animated object or armature to edit its keys." onChange={(e) => {s.switchClip(e.target.value);s.setFrame(a)}}
          >
            {choices.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select></label>
        )}
        {["Dope sheet", "Graph", "Clips", "Playback"].map((t) => (
          <button key={t} className={t === tab ? "on" : ""} onClick={() => view(t)}>
            {t}
          </button>
        ))}
        <label>
          <input type="checkbox" checked={s.motionPath} onChange={() => s.patchUi({ motionPath: !s.motionPath })} />{" "}
          Motion path
        </label>
        <label>
          <input type="checkbox" checked={s.onion} onChange={() => s.patchUi({ onion: !s.onion })} /> Onion ±5
        </label>
      </div>
      <div className="lm-time-body">
        {tab === "Playback" ? (
          <>
            <div className="strip">
              <label>
                End <input type="number" value={b} onChange={(e) => setting("frameEnd", +e.target.value)} />
              </label>
              <label>
                fps{" "}
                <input
                  aria-label="Playback fps"
                  title="Keep key times in seconds"
                  type="number"
                  min={1}
                  max={240}
                  key={fps}
                  defaultValue={fps}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                  onBlur={(e) => {
                    if (e.target.value) setting("fps", +e.target.value);
                    e.target.value = String(useLumen.getState().doc.settings.fps);
                  }}
                />
              </label>
              <label>
                Default easing{" "}
                <select
                  value={interp}
                  onChange={(e) =>
                    s.editDoc((d) => {
                      d.settings.interp = e.target.value as Interp;
                    })
                  }
                >
                  {["linear", "smooth", "constant"].map((n) => (
                    <option key={n}>{n}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Preview camera{" "}
              <select
                value={s.shot ?? ""}
                onChange={(e) => s.patchUi({ shot: e.target.value || undefined, preview: true })}
              >
                <option value="">Editor view</option>
                {s.doc.objects
                  .filter((x) => x.kind === "camera")
                  .map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
              </select>
            </label>
            <label>
              Audio guide{" "}
              <input
                type="file"
                accept="audio/*"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) load(URL.createObjectURL(f));
                }}
              />
            </label>
            {url && <button onClick={() => load("")}>Remove audio</button>}
            <p>Local playback only. Audio starts on frame {a}.</p>
          </>
        ) : tab === "Dope sheet" ? (
          s.doc.objects
            .filter((x) => x === o || x.keyframes.length)
            .map((x) => (
              <div className="track" key={x.id}>
                <button className={o === x ? "on" : ""} onClick={() => s.selectOnly(x.id)}>
                  {x.name}
                </button>
                <div
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    seek(Math.round(a + ((b - a) * (e.clientX - rect.left)) / rect.width));
                  }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const r = e.currentTarget.getBoundingClientRect();
                    const to = Math.max(a, Math.min(b, Math.round(a + ((b - a) * (e.clientX - r.left)) / r.width)));
                    const from = +e.dataTransfer.getData("application/lumen-" + x.id.toLowerCase());
                    if (!from || x.locked) return;
                    s.editDoc(
                      (d) =>
                        moveKeys(
                          d.objects.find((q) => q.id === x.id)!,
                          from,
                          to,
                          e.shiftKey,
                        ),
                      "Retimed keys.",
                    );
                    seek(to);
                  }}
                >
                  <i style={{ left: (100 * (s.frame - a)) / (b - a || 1) + "%" }} />
                  {[...new Set(x.keyframes.map((k) => k.frame))]
                    .filter((f) => f >= a && f <= b)
                    .map((f) => (
                      <button
                        draggable={!x.locked}
                        onDragStart={(e) =>
                          e.dataTransfer.setData("application/lumen-" + x.id.toLowerCase(), String(f))
                        }
                        key={f}
                        title={"Frame " + f + " · drag to move, Shift to copy"}
                        className="diamond"
                        style={{ left: (100 * (f - a)) / (b - a || 1) + "%" }}
                        onClick={(e) => {
                          e.stopPropagation();
                          s.selectOnly(x.id);
                          seek(f);
                        }}
                      />
                    ))}
                </div>
              </div>
            ))
        ) : o ? (
          <Editor key={o.id} o={o} graph={tab === "Graph"} seek={seek} />
        ) : (
          <p>Select an object.</p>
        )}
      </div>
      <audio ref={audio} src={url || undefined} hidden />
    </div>
  );
}

function Editor({ o, graph, seek }: { o: SceneObject; graph: boolean; seek: (f: number) => void }) {
  const s = useLumen(),
    { frameStart: a, frameEnd: b, interp } = s.doc.settings;
  const [channel, setChannel] = useState("position"),
    [axis, setAxis] = useState(0);
  const [name, rename] = useState("Action"),
    [strips, arrange] = useState<Strip[]>([]);
  const edit = (fn: (x: SceneObject) => void) =>
    s.editDoc((d) => {
      const x = d.objects.find((x) => x.id === o.id)!;
      if (x.locked) throw Error("Unlock the object first.");
      fn(x);
    });
  const active = o.clipName ?? "Timeline";
  if (!graph) {
    const frames = new Set<number>();
    let last = 1;
    for (const node of s.doc.objects) {
      const keys =
        (node.clipName ?? "Timeline") === active
          ? node.keyframes
          : node.otherClips?.find((c) => c.name === active)?.keys;
      for (const k of keys ?? []) {
        frames.add(k.frame);
        last = Math.max(last, k.frame);
      }
    }
    return (
      <>
        <div className="strip">
          <strong>
            {((last - 1) / s.doc.settings.fps).toFixed(3)} s · {frames.size} key times
          </strong>
          <button
            disabled={!frames.size}
            title="Entire scene with just this named animation"
            onClick={() => exportGLTF(s.doc, true, undefined, active).catch((e) => s.setError(String(e)))}
          >
            Export clip GLB
          </button>
          <input aria-label="New clip name" value={name} onChange={(e) => rename(e.target.value)} />
          <button onClick={() => edit((x) => newClip(x, name, []))}>New clip</button>
          <button onClick={() => edit((x) => newClip(x, name, x.keyframes))}>Duplicate</button>
          <button onClick={() => arrange([...strips, { clip: active, start: a, length: b - a + 1, fade: 0 }])}>
            + Strip
          </button>
          <button disabled={!strips.length} onClick={() => edit((x) => newClip(x, name, sequence(x, s.doc, strips)))}>
            Bake mix
          </button>
        </div>
        {strips.map((strip, i) => (
          <div className="strip" key={i}>
            {strip.clip}
            {(["start", "length", "fade"] as const).map((k) => (
              <label key={k}>
                {k}{" "}
                <input
                  type="number"
                  min={k === "fade" ? 0 : 1}
                  value={strip[k]}
                  onChange={(e) =>
                    arrange(
                      strips.map((v, j) =>
                        i === j ? { ...v, [k]: Math.max(k === "fade" ? 0 : 1, Math.round(+e.target.value)) } : v,
                      ),
                    )
                  }
                />
              </label>
            ))}
            <button onClick={() => arrange(strips.filter((_, j) => i !== j))}>Remove</button>
          </div>
        ))}
        <small>
          Export includes the whole scene and only tracks named “{active}”. Add the active clip as a strip. Later strips
          fade over earlier ones. Bake to a new name before changing objects.
        </small>
      </>
    );
  }
  const bone = o.bones?.find((x) => x.id === channel);
  const field = bone ? "boneRotation" : (channel as "position" | "rotation" | "scale");
  const keys = o.keyframes.filter((k) => k.boneId === bone?.id && k[field]);
  const key = keys.find((k) => k.frame === s.frame);
  const values = keys.map((k) => k[field]![axis]);
  const lo = Math.min(0, ...values),
    hi = Math.max(1, ...values);
  const x = (f: number) => 10 + (780 * (f - a)) / (b - a || 1),
    y = (v: number) => 77 - (69 * (v - lo)) / (hi - lo);
  const track = { ...o, keyframes: keys, shapes: undefined };
  const points = keys.length
    ? Array.from({ length: 161 }, (_, i) => {
        const f = a + ((b - a) * i) / 160,
          p = sampleObject(track, f, interp);
        return [x(f), y((bone ? p.boneRot[bone.id] : p[field as "position" | "rotation" | "scale"])![axis])].join(",");
      }).join(" ")
    : "";
  function update(fn: (k: Keyframe) => void) {
    edit((obj) => fn(obj.keyframes.find((k) => k.frame === s.frame && k.boneId === bone?.id)!));
    seek(s.frame);
  }
  const ease = key?.ease;
  return (
    <>
      <div className="strip">
        <select aria-label="Channel" value={channel} onChange={(e) => setChannel(e.target.value)}>
          {["position", "rotation", "scale"].map((c) => (
            <option key={c}>{c}</option>
          ))}
          {o.bones?.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        {["X", "Y", "Z"].map((v, i) => (
          <button key={v} className={axis === i ? "on" : ""} onClick={() => setAxis(i)}>
            {v}
          </button>
        ))}
        {key ? (
          <>
            <label>
              Value{" "}
              <input
                type="number"
                step=".1"
                value={key[field]![axis]}
                onChange={(e) =>
                  update((k) => {
                    k[field]![axis] = +e.target.value;
                  })
                }
              />
            </label>
            <select
              aria-label="Outgoing easing"
              value={Array.isArray(ease) ? "custom" : (ease ?? "default")}
              onChange={(e) =>
                update((k) => {
                  const v = e.target.value;
                  k.ease = v === "default" ? undefined : v === "custom" ? [0.1, 0.9] : (v as Interp);
                })
              }
            >
              {["default", "smooth", "constant", "linear", "custom"].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {!ease && field !== "boneRotation" && key.source?.[field] && (
              <small>Source · {key.source[field]?.mode}</small>
            )}
            {Array.isArray(ease) &&
              ease.map((v, i) => (
                <label key={i}>
                  P{i + 1}
                  <input
                    type="number"
                    step=".05"
                    value={v}
                    onChange={(e) =>
                      update((k) => {
                        if (Array.isArray(k.ease)) k.ease[i] = +e.target.value;
                      })
                    }
                  />
                </label>
              ))}
          </>
        ) : (
          <span>Select a key · rotations in radians</span>
        )}
      </div>
      <svg className="curves" viewBox="0 0 800 85" preserveAspectRatio="none">
        <path stroke="#555" d={"M0 " + y(0) + "H800"} />
        <path stroke="#ccc" d={"M" + x(s.frame) + " 0V85"} />
        <polyline points={points} stroke={["#ff8764", "#8ed783", "#70adff"][axis]} strokeWidth="2" fill="none" />
        {keys.map((k) => (
          <circle
            key={k.frame}
            cx={x(k.frame)}
            cy={y(k[field]![axis])}
            r={5}
            fill={k === key ? "white" : "orange"}
            onClick={() => seek(k.frame)}
          />
        ))}
      </svg>
    </>
  );
}
