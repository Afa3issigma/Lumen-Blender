import { auditSurface } from "./audit";
import { flipFaces } from "./mesh";
import { useEffect, useRef, useState } from "react";
import { embeddedImage, textureFields, idbGet, idbSet, parseProject, serializeDoc } from "./io";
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
  const findings: { id: string; name: string; faces: number[]; kind: string }[] = [];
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
    const { open, coincident, degenerate, inward } = auditSurface(mesh);
    if (open) issues.push(o.name + " — " + open + " open edges (expected on sheets)");
    for (const [kind, faces] of Object.entries({ coincident, degenerate, inward }))
      if (faces.length) findings.push({ id: o.id, name: o.name, faces, kind });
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
  if (triangles > 500000) issues.push("High triangle count. Use Assets → Optimize for reduced copies.");
  return { vertices, triangles, issues, findings };
}

export function Inspector({ close }: { close: () => void }) {
  const [report, refresh] = useState(() => inspect(useLumen.getState().doc));
  const [missing, setMissing] = useState<{ id: string; name: string; field: (typeof textureFields)[number] }[]>([]);
  const worker = useRef<Worker | null>(null);
  const [scanning, busy] = useState(false);
  const [scan, show] = useState("");
  const [hits, mark] = useState<typeof report.findings>([]);
  useEffect(()=>()=>worker.current?.terminate(),[]);
  function stop(message:string) {
    worker.current?.terminate();
    worker.current=null;
    busy(false);
    show(message);
  }
  function scanScene() {
    if (worker.current) return stop("Scan cancelled.");
    const doc=useLumen.getState().doc;
    busy(true);
    mark([]);
    show("Checking visible base meshes…");
    try {
      const w=new Worker(new URL("./intersections.worker.ts",import.meta.url),{type:"module"});
      worker.current=w;
      w.onerror=()=>stop("Could not run the surface check.");
      w.onmessage=({data})=>{
        if (worker.current!==w) return;
        if (doc!==useLumen.getState().doc) return stop("Scene changed. Scan again.");
        if (data.error) return stop(data.error);
        mark(data.findings);
        stop(data.findings.length ? "Select faces to inspect each result." : "No crossings or coplanar overlaps found.");
      };
      w.postMessage(doc);
    } catch(e) { stop((e as Error).message); }
  }
  const [error, failRead] = useState("");
  useEffect(() => {
    const images: HTMLImageElement[] = [];
    for (const m of useLumen.getState().doc.materials) {
      for (const field of textureFields) {
        const src = m[field];
        if (!src) continue;
        const fail = () => setMissing((old) => [...old, { name: m.name, id: m.id, field }]);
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
      <h2>Creative Suite · Inspector</h2>
      <p>
        Base meshes · {report.vertices.toLocaleString()} vertices · {report.triangles.toLocaleString()} triangles
      </p>
      <p className="lm-muted">
        Checks connectivity, winding, duplicate faces, material references and local image availability.
      </p>
      <button className="lm-chip on" onClick={scanScene}>{scanning?"Cancel scan":"Scan intersections"}</button>
      <p className="lm-muted">Visible base meshes only. Crossings may be intentional. Coplanar overlaps can flicker. Shared edges are ignored.</p>
      <p role="status">{scan}</p>
      {[...hits,...report.findings].map((row) => (
        <div className="lm-row" key={row.id + row.kind}>
          <span>
            {row.name} · {row.faces.length} {row.kind} faces
          </span>
          <button
            className="lm-chip"
            onClick={() => {
              const s = useLumen.getState();
              s.selectOnly(row.id);
              s.patchUi({
                mode: "edit",
                elem: "face",
                previewMods: false,
                tool: "select",
                rightTab: "props",
                isolated: null,
              });
              s.setElementSelection({ faces: row.faces });
              close();
            }}
          >
            Select faces
          </button>
          {row.kind === "inward" && (
            <button
              className="lm-chip"
              onClick={() => {
                const s = useLumen.getState();
                s.selectOnly(row.id);
                s.editMesh((m) => flipFaces(m, row.faces), "Corrected winding on closed shells.");
                mark([]); stop("");
                refresh(inspect(useLumen.getState().doc));
              }}
            >
              Orient outward
            </button>
          )}
        </div>
      ))}
      {report.issues.map((line, i) => (
        <p key={i}>{line}</p>
      ))}
      {missing.map(({ id, name, field }) => (
        <label className="lm-row" key={id + field}>
          {name} · {field} <span className="lm-chip">Relink</span>
          <input
            hidden
            type="file"
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              try {
                const src = await embeddedImage(file);
                useLumen.getState().updateMaterial(id, { [field]: src });
                setMissing((rows) => rows.filter((x) => x.id !== id || x.field !== field));
                failRead("");
              } catch {
                failRead("Image unavailable. Choose another file.");
              }
            }}
          />
        </label>
      ))}
      {error && <p role="alert">{error}</p>}
      {!scan && !report.issues.length && !report.findings.length && !missing.length && (
        <p>No issues detected by these checks.</p>
      )}
      <button className="lm-chip" onClick={close}>
        Close
      </button>
    </section>
  );
}
