import { useEffect, useState } from "react";
import { embeddedImage,textureFields,idbGet, idbSet, parseProject, serializeDoc } from "./io";
import { useLumen } from "./store";
import { validateMesh } from "./mesh";
import type { Doc } from "./types";

type Snapshot = { name: string; time: number; text: string; thumbnail: string };
const key = "lumen.history";

export function History({ close, capture }: { close: () => void; capture: () => HTMLCanvasElement | undefined }) {
  const [rows, setRows] = useState<Snapshot[]>();
  const [name, setName] = useState("Untitled");
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    idbGet<Snapshot[]>(key)
      .then((data) => setRows(data ?? []))
      .catch((e) => setError(String(e)));
  }, []);
  async function save() {
    if (!rows || busy) return;
    setBusy(true);
    try {
      const text = serializeDoc(useLumen.getState().doc);
      const source = capture();
      let thumbnail = "";
      if (source?.width && source.height) {
        const canvas = document.createElement("canvas");
        canvas.width = 160;
        canvas.height = Math.min(180, Math.round((160 * source.height) / source.width));
        canvas.getContext("2d")!.drawImage(source, 0, 0, canvas.width, canvas.height);
        thumbnail = canvas.toDataURL("image/jpeg", 0.75);
      }
      const next = [{ name: name.trim(), time: Date.now(), text, thumbnail }, ...rows].slice(0, 12);
      await idbSet(key, next);
      setRows(next);
      setError("");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  function restore(row: Snapshot) {
    try {
      const doc = parseProject(row.text);
      const s = useLumen.getState();
      s.beginChange();
      useLumen.setState({
        doc,
        revision: s.revision + 1,
        selectedIds: [],
        activeId: null,
        mode: "object",
        frame: doc.settings.frameStart,
        playing: false,
        isolated: null,
        selVerts: [],
        selEdges: [],
        selFaces: [],
        status: "Restored " + row.name,
      });
      close();
    } catch (e) {
      setError(String(e));
    }
  }
  return (
    <section className="lm-dialog">
      <h2>Project history</h2>
      <p>Keep the latest 12 snapshots on this browser. Download a project for a permanent copy.</p>
      <div className="lm-row">
        <input className="lm-field" aria-label="Snapshot name" value={name} onChange={(e) => setName(e.target.value)} />
        <button className="lm-chip on" disabled={busy || !rows || !name.trim()} onClick={save}>
          Save snapshot
        </button>
      </div>
      <input
        className="lm-field"
        placeholder="Find a project"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
      />
      {error && <p role="alert">{error}</p>}
      {rows
        ?.filter((r) => r.name.toLowerCase().includes(query.toLowerCase()))
        .map((r) => (
          <div className="lm-row" style={{ height: "auto", padding: "8px 0" }} key={r.time}>
            {r.thumbnail && <img width="80" alt="" src={r.thumbnail} />}
            <span style={{ flex: 1, overflowWrap: "anywhere" }}>
              {r.name}
              <br />
              {new Date(r.time).toLocaleString()}
            </span>
            <button className="lm-chip" onClick={() => restore(r)}>
              Restore
            </button>
          </div>
        ))}
      <button className="lm-chip" onClick={close}>
        Close
      </button>
    </section>
  );
}

export function inspect(doc: Doc) {
  const issues: string[] = [];
  let vertices = 0,
    triangles = 0;
  for (const o of doc.objects) {
    if (o.kind !== "mesh") continue;
    const mesh = o.geometryId && doc.geometries[o.geometryId]?.mesh;
    if (!mesh) {
      issues.push(o.name + " — missing mesh");
      continue;
    }
    const err = validateMesh(mesh);
    if (err) {
      issues.push(o.name + " — " + err);
      continue;
    }
    vertices += mesh.pos.length / 3;
    const faces = new Set<string>();
    const edges = new Map<string, number>();
    let duplicates = 0,
      repeated = 0,
      winding = 0,
      nonmanifold = 0;
    for (const f of mesh.faces) {
      triangles += f.length - 2;
      const key = [...f].sort((a, b) => a - b).join(",");
      if (faces.has(key)) duplicates++;
      faces.add(key);
      if (new Set(f).size !== f.length) repeated++;
      for (let i = 0; i < f.length; i++) {
        const a = f[i],
          b = f[(i + 1) % f.length];
        const edge = Math.min(a, b) + "/" + Math.max(a, b);
        const sign = a < b ? 1 : -1;
        const prior = edges.get(edge);
        if (prior === sign) winding++;
        if (prior === 2) nonmanifold++;
        edges.set(edge, prior === undefined ? sign : prior === 2 || prior === 3 ? 3 : 2);
      }
    }
    if (duplicates) issues.push(o.name + " — duplicate faces: " + duplicates);
    if (repeated) issues.push(o.name + " — faces with repeated vertices: " + repeated);
    if (winding) issues.push(o.name + " — inconsistent edge directions: " + winding);
    if (nonmanifold) issues.push(o.name + " — edges shared by more than two faces: " + nonmanifold);
    if (o.materialId && !doc.materials.some((m) => m.id === o.materialId)) issues.push(o.name + " — missing material");
    if (mesh.pos.length > 900000) issues.push(o.name + " — approaching the 400,000 vertex limit");
  }
  return { vertices, triangles, issues };
}

export function Inspector({ close }: { close: () => void }) {
  const [report] = useState(() => inspect(useLumen.getState().doc));
  const [missing, setMissing] = useState<{id:string;name:string;field:typeof textureFields[number]}[]>([]);
  const [error,failRead]=useState("");
  useEffect(() => {
    const images: HTMLImageElement[] = [];
    for (const m of useLumen.getState().doc.materials) {
      for (const field of textureFields) {
        const src = m[field];
        if (!src) continue;
        const fail = () => setMissing((old) => [...old, {name:m.name,id:m.id,field}]);
        if (!/^(data:image\/|blob:)/.test(src)) {
          fail();
          continue;
        }
        const img = new Image();
        images.push(img);
        img.onerror = fail;
        img.src = src;
      }
    }
    return () =>
      images.forEach((img) => {
        img.onerror = null;
      });
  }, []);
  return (
    <section className="lm-dialog">
      <h2>Lumen Inspector</h2>
      <p>
        Base meshes · {report.vertices.toLocaleString()} vertices · {report.triangles.toLocaleString()} triangles
      </p>
      <p className="lm-muted">
        Checks connectivity, winding, duplicate faces, material references and local image availability.
      </p>
      {report.issues.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {missing.map(({id,name,field})=><label className="lm-row" key={id+field}>
        {name} · {field} <span className="lm-chip">Relink</span>
        <input hidden type="file" accept="image/*" onChange={async e=>{
          const file=e.target.files?.[0];if(!file)return;
          try{
            const src=await embeddedImage(file);
            useLumen.getState().updateMaterial(id,{[field]:src});
            setMissing(rows=>rows.filter(x=>x.id!==id||x.field!==field));
            failRead("");
          }catch{failRead("Image unavailable. Choose another file.")}
        }}/>
      </label>)}
      {error&&<p role="alert">{error}</p>}
      {!report.issues.length && !missing.length && <p>No issues detected by these checks.</p>}
      <button className="lm-chip" onClick={close}>
        Close
      </button>
    </section>
  );
}
