import { useState, useMemo, useEffect, useRef } from "react";
import { useLumen } from "./store";
import { idbSet, idbGet } from "./io";
import {
  captureAsset,
  insertAsset,
  mergeMaterials,
  duplicateMaterials,
  installLevels,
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
    [ratio, change] = useState(0.5),
    [busy, wait] = useState(false),
    [size, resize] = useState(1024);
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
        s.editDoc(
          (doc) => installLevels(doc, o, e.data.levels),
          "Created " + e.data.levels.length + " hidden LOD copies. Show them in Outliner.",
        );
      };
      w.postMessage({ mesh, ratios });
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
