import { presets } from "./environment";
import { angles, frameShot } from "./presentation";
import { rigs, studioRig } from "./lighting";
import { useState, useRef, useEffect } from "react";
import { useLumen } from "./store";
import { defaults, type RenderOptions } from "./studioCore";

function fileURL(f: File) {
  return new Promise<string>((ok, fail) => {
    const reader = new FileReader();
    reader.onload = () => ok(String(reader.result));
    reader.onerror = () => fail(Error("Image read failed."));
    reader.readAsDataURL(f);
  });
}
export function Studio() {
  const s = useLumen();
  const [onlySelected, scope] = useState(false);
  const config = { ...defaults, ...s.doc.settings.studio };
  const { frameStart, frameEnd, fps } = s.doc.settings;
  const [start, first] = useState(frameStart),
    [end, last] = useState(frameEnd);
  const [format, choose] = useState("png");
  const [message, report] = useState(""),
    [preview, show] = useState(""),
    [busy, working] = useState(false);
  const task = useRef<AbortController | null>(null);
  useEffect(() => () => task.current?.abort(), []);
  useEffect(
    () => () => {
      if (preview) URL.revokeObjectURL(preview);
    },
    [preview],
  );
  function set(p: Partial<RenderOptions>) {
    s.editDoc((d) => {
      d.settings.studio = { ...defaults, ...d.settings.studio, ...p };
    });
  }
  async function render(sequence: boolean) {
    const controller = new AbortController();
    task.current = controller;
    working(true);
    report("Loading renderer…");
    try {
      const { renderJob } = await import("./render");
      let { blob, warning } = await renderJob(
        s.doc,
        config,
        sequence ? start : s.frame,
        sequence ? end : s.frame,
        controller.signal,
        report,
      );
      controller.signal.throwIfAborted();
      if (!sequence && format !== "png") {
        const source = await createImageBitmap(blob);
        const canvas = document.createElement("canvas");
        canvas.width = source.width;
        canvas.height = source.height;
        const ctx = canvas.getContext("2d")!;
        if (format === "jpeg") {
          ctx.fillStyle = config.background;
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
        ctx.drawImage(source, 0, 0);
        source.close();
        blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob((x) => (x ? resolve(x) : reject(Error("Image encoding failed."))), "image/" + format, 0.95),
        );
      }
      const url = URL.createObjectURL(blob),
        png = blob.type.startsWith("image/"),
        suffix = blob.type.split("/")[1];
      if (png) show(url);
      else setTimeout(() => URL.revokeObjectURL(url), 60000);
      const a = document.createElement("a");
      a.href = url;
      a.download = png ? "lumen-" + (sequence ? start : s.frame) + "." + suffix : "lumen-" + fps + "fps.zip";
      a.click();
      report(
        (png ? suffix.toUpperCase() + " ready" : "PNG sequence ready") +
          " · " +
          (blob.size / 1024).toFixed(1) +
          " KB " +
          warning,
      );
    } catch (err) {
      report(controller.signal.aborted ? "Render cancelled." : String(err));
    } finally {
      working(false);
      task.current = null;
    }
  }
  const toggle = (k: keyof RenderOptions, label: string) => (
    <label className="lm-row">
      <input type="checkbox" checked={!!config[k]} onChange={(e) => set({ [k]: e.target.checked })} />
      {label}
    </label>
  );
  const number = (k: keyof RenderOptions, label: string, min: number, max: number, step = 1) => (
    <label className="lm-row">
      {label}
      <input
        type="number"
        className="lm-field"
        value={Number(config[k])}
        min={min}
        max={max}
        step={step}
        onChange={(e) => set({ [k]: +e.target.value })}
      />
    </label>
  );
  return (
    <div className="studio">
      <fieldset disabled={busy} className="lm-block">
        <b>Creative Suite · Studio</b>
        <label className="lm-row">Frame
          <select aria-label="Framing subject" className="lm-field" value={onlySelected?"selected":"all"} onChange={e=>scope(e.target.value==="selected")}>
            <option value="all">All visible</option>
            <option value="selected">Selection</option>
          </select>
        </label>
        <div style={{display:"flex", flexWrap:"wrap",gap:4}}>
          {Object.keys(angles).map(angle=><button key={angle} className="lm-chip" onClick={()=>{
            let id="";
            s.editDoc(d=>{ id=frameShot(d,s.frame,angle,onlySelected?s.selectedIds:undefined); },"Framed Studio camera.");
            if (id) s.patchUi({inset:id, playing:false});
          }}>{angle}</button>)}
        </div>
        <p>Angles update the Studio camera and center the cursor. Reframe after changing aspect ratio.</p>
        {toggle("sweep","Seamless backdrop")}
        {config.sweep && <>
          <label className="lm-row">Backdrop color
            <input type="color" value={config.sweepColor} onChange={e=>set({sweepColor:e.target.value})}/>
          </label>
          <p>Render only · floor fits all visible meshes at the first frame. Disable for turntables.</p>
        </>}
      </fieldset>
      <div className="lm-block">
        <b>
          Camera render · {config.width} × {config.height}
        </b>
        <div>
          <select
            aria-label="Still format"
            disabled={busy}
            value={format}
            className="lm-field"
            onChange={(e) => choose(e.target.value)}
          >
            <option value="png">PNG</option>
            <option value="jpeg">JPEG · opaque</option>
            <option value="webp">WebP</option>
          </select>
          <button className="lm-chip on" disabled={busy} onClick={() => render(false)}>
            Render {format.toUpperCase()}
          </button>
          <button className="lm-chip" disabled={busy || config.path} onClick={() => render(true)}>
            Export frames
          </button>
          {busy && (
            <button className="lm-chip" onClick={() => task.current?.abort()}>
              Cancel
            </button>
          )}
        </div>
        <p role="status">{message}</p>
        {preview && (
          <a href={preview} download="lumen">
            <img className="still" src={preview} alt="Last camera render" />
          </a>
        )}
      </div>
      <fieldset disabled={busy}>
        <div className="lm-block">
          <select
            aria-label="Scene camera"
            className="lm-field"
            value={config.camera}
            onChange={(e) => set({ camera: e.target.value })}
          >
            <option value="">First scene camera</option>
            {s.doc.objects
              .filter((o) => o.kind === "camera")
              .map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name}
                </option>
              ))}
          </select>
          {toggle("turntable", "Turntable around cursor")}
          {config.turntable && (
            <p>
              Export frames for one orbit about world Y. Place the 3D cursor at the product center. The camera looks at
              the cursor.
            </p>
          )}
          {toggle("orthographic", "Orthographic lens")}
          {config.orthographic && number("span", "Vertical span", 0.01, 1000, 0.5)}
          {[
            [640, 360],
            [1280, 720],
            [1920, 1080],
            [3840, 2160],
            [1080, 1080],
          ].map(([width, height]) => (
            <button key={width} className="lm-chip" onClick={() => set({ width, height })}>
              {width}×{height}
            </button>
          ))}
          {number("width", "Width", 16, 8192)}
          {number("height", "Height", 16, 8192)}
          {toggle("transparent", "Transparent background")}
          <label className="lm-row">
            Background & haze
            <input type="color" value={config.background} onChange={(e) => set({ background: e.target.value })} />
          </label>
          <p>
            Still · frame {s.frame}{" "}
            <button className="lm-chip" onClick={() => s.patchUi({ timelineOpen: !s.timelineOpen, playing: false })}>
              Timeline
            </button>
          </p>
          <label className="lm-row">
            First frame
            <input className="lm-field" type="number" value={start} onChange={(e) => first(+e.target.value)} />
          </label>
          <label className="lm-row">
            Last frame
            <input className="lm-field" type="number" value={end} onChange={(e) => last(+e.target.value)} />
          </label>
          <small>Numbered PNGs · {fps} fps · ZIP up to 256 MB. Stay on Studio while rendering.</small>
        </div>
        <div className="lm-block">
          <b>Studio lighting</b>
          <div className="lm-row">
            {Object.keys(rigs).map((name) => (
              <button
                key={name}
                className="lm-chip"
                disabled={busy}
                onClick={() => s.editDoc((d) => studioRig(d, name), name + " lights aimed at the cursor.")}
              >
                {name}
              </button>
            ))}
          </div>
          <small>Creates or updates three area lights around the cursor. Other scene lights stay on.</small>
        </div>
        <div className="lm-block">
          <b>Environment</b>
          <label className="lm-row">Lighting
            <select className="lm-field" value={config.environment?"custom":config.preset} onChange={e=>set({preset:e.target.value,environment:""})}>
              {config.environment && <option value="custom">Imported HDR</option>}
              {presets.map(v=><option key={v}>{v}</option>)}
            </select>
          </label>
          <label className="lm-row">Reflection quality
            <select className="lm-field" value={config.quality} onChange={e=>set({quality:e.target.value})}>
              {["low","balanced","high"].map(v=><option key={v}>{v}</option>)}
            </select>
          </label>
          {config.quality!=="low" ? toggle("probe","Local probe at cursor") : <p>Low uses a smaller sky map and skips the probe.</p>}
          {config.probe && config.quality!=="low" && <p>WebGL renders capture nearby objects at the 3D cursor. Place it outside the model.</p>}
          <label className="lm-chip">
            {config.environment ? "Replace HDR" : "Load HDR or EXR"}
            <input
              hidden
              type="file"
              accept=".hdr,.exr"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                try {
                  const exr =
                    f.size >= 4 && new DataView(await f.slice(0, 4).arrayBuffer()).getUint32(0, true) === 20000630;
                  if (
                    f.size > 24 * 1024 * 1024 ||
                    (!exr && !(await f.slice(0, 12).text()).match(/^#\?(RADIANCE|RGBE)/))
                  )
                    throw Error("Choose an EXR or Radiance HDR up to 24 MB.");
                  set({ environment: await fileURL(f), sky: true });
                } catch (err) {
                  report(String(err));
                }
              }}
            />
          </label>
          {config.environment && (
            <button className="lm-chip" onClick={() => set({ environment: "" })}>
              Reset sky
            </button>
          )}
          {toggle("sky", "Show sky behind scene")}
          {number("power", "Sky strength", 0, 20, 0.1)}
          {number("angle", "Rotation °", -360, 360, 5)}
          {number("exposure", "Exposure", 0.01, 10, 0.1)}
          <label className="lm-row">
            Tone mapping
            <select className="lm-field" value={config.tone} onChange={(e) => set({ tone: e.target.value })}>
              {["ACES", "AgX", "Reinhard", "Linear"].map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="lm-block">
          <b>Render engine</b>
          {toggle("path", "WebGPU path tracing · experimental")}
          {config.path ? (
            <>
              {number("samples", "Samples", 1, 1024)}
              {number("bounces", "Bounces", 1, 12)}
              <p>Still images only. Uses WebGL if tracing is unavailable. Screen effects apply to WebGL only.</p>
            </>
          ) : (
            <>
              {toggle("shadows", "Shadow maps")}
              {toggle("dof", "Camera depth of field")}
              {number("ao", "Ambient occlusion", 0, 1, 0.05)}
              {number("reflection", "Screen reflections", 0, 1, 0.05)}
              {number("fog", "Distance fog", 0, 1, 0.01)}
              {number("volume", "Light scattering", 0, 1, 0.01)}
              {config.volume > 0 && (
                <small>Uses up to four point or spot lights. Scattering ignores shadow maps.</small>
              )}
              {number("bloom", "Bloom", 0, 2, 0.05)}
              <label className="lm-row">
                Motion blur
                <select className="lm-field" value={config.shutter} onChange={(e) => set({ shutter: +e.target.value })}>
                  {[1, 2, 4, 8].map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? "Off" : n + " samples"}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
        </div>
      </fieldset>
    </div>
  );
}
