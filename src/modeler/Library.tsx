import { useState, useMemo, useEffect, useRef } from "react";
import { useLumen } from "./store";
import { idbSet, idbGet } from "./io";
import {
  captureAsset,
  insertAsset,
  mergeMaterials,
  duplicateMaterials,
  installLevels,useLOD,
  lodSource,
  type Asset,
} from "./studioCore";
import type { SceneObject } from "./types";

const storage = "lumen.assets.1";
export function Library() {
  const s = useLumen();
  const o = s.doc.objects.find((x) => x.id === s.activeId);
  const [rows, load] = useState<Asset[]>(),
    [query, search] = useState(""),
    [tags, tag] = useState(""),
    [name, rename] = useState("");
  const [busy, wait] = useState(false);
  useEffect(() => {
    idbGet<Asset[]>(storage)
      .then((a) => load(a ?? []))
      .catch(() => s.setError("Local library unavailable."));
  }, []);
  useEffect(() => {
    rename(o?.name ?? "");
    tag("");
  }, [o?.id]);
  async function save(list: Asset[]) {
    wait(true);
    try {
      await idbSet(storage, list);
      load(list);
      s.setStatus("Updated local library.");
    } catch {
      s.setError("Local storage full or unavailable.");
    } finally {
      wait(false);
    }
  }
  function add(a: Asset, linked: boolean) {
    let id = "";
    s.editDoc(
      (d) => {
        id = insertAsset(d, a, linked);
      },
      "Added " + a.name + " at the cursor.",
    );
    if (id && useLumen.getState().doc.objects.some((x) => x.id === id)) s.selectOnly(id);
  }
  const duplicates = useMemo(() => duplicateMaterials(s.doc).size, [s.doc.materials]);
  return (
    <>
      <details open className="lm-fold">
        <summary>Local mesh library</summary>
        <p className="lm-muted">
          Store a reusable mesh, its modifiers and material in this browser. Linked inserts share geometry and material
          within this project.
        </p>
        <input
          className="lm-field"
          aria-label="Asset name"
          placeholder="Asset name"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <input
          className="lm-field"
          aria-label="Asset tags"
          placeholder="Tags · vehicle, wheel"
          value={tags}
          onChange={(e) => tag(e.target.value)}
        />
        <button
          className="lm-chip"
          disabled={!rows || busy || !o?.geometryId}
          onClick={() => {
            try {
              save([captureAsset(s.doc, o!, name, tags), ...rows!]);
            } catch (e) {
              s.setError(String(e));
            }
          }}
        >
          Save mesh
        </button>
        <input
          className="lm-field"
          placeholder="Search names and tags"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        {rows
          ?.filter((a) =>
            query
              .toLowerCase()
              .split(/\s+/)
              .every((q) => (a.name + " " + a.tags).toLowerCase().includes(q)),
          )
          .map((a) => (
            <div className="lm-block" key={a.id}>
              <b>{a.name}</b> · {a.geometry.mesh.pos.length / 3} verts<p className="lm-muted">{a.tags}</p>
              <button className="lm-chip" onClick={() => add(a, false)}>
                Insert
              </button>
              <button className="lm-chip" onClick={() => add(a, true)}>
                Linked
              </button>
              <button
                disabled={busy}
                className="lm-chip"
                onClick={() => {
                  if (confirm("Remove " + a.name + " from the local library?")) save(rows.filter((x) => x.id !== a.id));
                }}
              >
                Remove
              </button>
            </div>
          ))}
      </details>
      <details className="lm-fold">
        <summary>Optimize</summary>
        <button
          disabled={!duplicates}
          className="lm-chip"
          onClick={() => s.editDoc(mergeMaterials, "Merged matching materials.")}
        >
          Merge duplicates ({duplicates})
        </button>
        <p>Identical materials will share edits. Undo restores independent copies.</p>
        {o?.geometryId && <Optimize key={o.id} o={o} />}
      </details>
    </>
  );
}

function Optimize({ o }: { o: SceneObject }) {
  const s = useLumen(),
    [report,showReport]=useState<string[]>([]),
    [ratio, change] = useState(0.5),
    [busy, wait] = useState(false),
    [size, resize] = useState(1024);
  const [comparison,show]=useState("");
  const task=useRef<AbortController|null>(null);
  useEffect(()=>()=>{if(comparison)URL.revokeObjectURL(comparison);},[comparison]);
  useEffect(()=>()=>task.current?.abort(),[]);
  const worker = useRef<Worker | null>(null);
  useEffect(() => () => worker.current?.terminate(), []);
  function generate(ratios: number[]) {
    try {
      const mesh = lodSource(s.doc, o);
      const w = new Worker(new URL("./simplify.worker.ts", import.meta.url), { type: "module" });
      worker.current = w;
      wait(true);
      const finish = () => {
        w.terminate();
        wait(false);
      };
      w.onerror = () => {
        finish();
        s.setError("Mesh reduction failed.");
      };
      w.onmessage = (e) => {
        finish();
        if (e.data.error) {
          s.setError(e.data.error);
          return;
        }
        if (useLumen.getState().revision !== s.revision) {
          s.setError("Scene changed. Try again.");
          return;
        }
        showReport(e.data.warnings);
        if(!e.data.levels.length)return;
        s.editDoc(
          (doc) => installLevels(doc, o, e.data.levels),
          "Created " + e.data.levels.length + " hidden LOD copies. Compare below.",
        );
      };
      w.postMessage({ mesh, ratios,materials:o.faceMaterials });
    } catch (e) {
      s.setError(String(e));
    }
  }
  const m = s.doc.materials.find((m) => m.id === o.materialId);
  async function compress() {
    try {
      const img = new Image();
      img.src = m!.mapUrl!;
      await img.decode();
      const canvas = document.createElement("canvas"),
        factor = Math.min(1, size / Math.max(img.width, img.height));
      canvas.width = Math.max(1, Math.round(img.width * factor));
      canvas.height = Math.max(1, Math.round(img.height * factor));
      const ctx = canvas.getContext("2d")!;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const url = canvas.toDataURL("image/webp", 0.9);
      if (url.length >= m!.mapUrl!.length) {
        s.setStatus("Original texture is already smaller.");
        return;
      }
      if (useLumen.getState().revision !== s.revision) throw Error("Material changed. Try again.");
      s.updateMaterial(m!.id, { mapUrl: url });
      s.setStatus("Base color reduced by " + Math.round(100 * (1 - url.length / m!.mapUrl!.length)) + "%.");
    } catch (e) {
      s.setError(String(e));
    }
  }
  return (
    <div className="lm-block">
      <b>{o.name}</b>
      <label className="lm-row">
        Keep {Math.round(ratio * 100)}%
        <input
          aria-label="Keep triangles"
          type="range"
          min=".05"
          max=".95"
          step=".05"
          value={ratio}
          onChange={(e) => change(+e.target.value)}
        />
      </label>
      <button className="lm-chip" disabled={busy} onClick={() => generate([ratio])}>
        Reduce a copy
      </button>
      <button className="lm-chip" disabled={busy} onClick={() => generate([0.5, 0.25, 0.125])}>
        Generate LODs
      </button>
      <p>
        {busy
          ? "Reducing…"
          : "Creates hidden, editable versions of the evaluated mesh. Boundaries and UV seams can limit reduction."}
      </p>
      {busy && <button className="lm-chip" onClick={()=>{worker.current?.terminate();task.current?.abort();wait(false);}}>Cancel</button>}
      {report.map((line,i)=><p key={i}>{line}</p>)}
      {s.doc.objects.some(x=>x.metadata?.lumenLODSource===o.id)&&<>
        <button className="lm-chip" onClick={()=>s.editDoc(d=>useLOD(d,o,0),"Original visible.")}>Show original</button>
        <button className="lm-chip" disabled={busy} onClick={async()=>{
          const controller=new AbortController();
          task.current=controller;wait(true);
          try{
            const {compareLevels}=await import("./previews");
            const image=await compareLevels(s.doc,o.id,controller.signal,s.setStatus);
            if(!controller.signal.aborted)show(URL.createObjectURL(image));
          }catch(err){if(!controller.signal.aborted)s.setError(String(err));}
          finally{if(task.current===controller)wait(false);}
        }}>Compare levels</button>
        {comparison&&<a href={comparison} download="comparison.png"><img style={{width:"100%"}} alt="Download level comparison" src={comparison}/></a>}
        <p>Choose a level to preview and export it in place of the original.</p>
        {s.doc.objects.filter(x=>x.metadata?.lumenLODSource===o.id).map(x=>{
          const n=s.doc.geometries[x.geometryId!].mesh.faces.reduce((sum,f)=>sum+f.length-2,0);
          const before=Number(x.metadata?.lumenBefore);
          return <button key={x.id} className={"lm-chip"+(x.visible?" on":"")} onClick={()=>s.editDoc(d=>useLOD(d,o,Number(x.metadata!.lumenLevel)),x.name+" visible.")}>
            {x.name} · {before} → {n} tris ({(100*n/before).toFixed(1)}%)
          </button>
        })}
      </>}
      {m?.mapUrl && !m.useNodes && (
        <>
          <select
            aria-label="Maximum texture size"
            className="lm-field"
            value={size}
            onChange={(e) => resize(+e.target.value)}
          >
            {[256, 512, 1024, 2048, 4096].map((n) => (
              <option key={n} value={n}>
                {n} px
              </option>
            ))}
          </select>
          <button className="lm-chip" onClick={compress}>
            Compress shared base color
          </button>
          <p>Lossy WebP · 90% quality. Undo restores the original.</p>
        </>
      )}
    </div>
  );
}
