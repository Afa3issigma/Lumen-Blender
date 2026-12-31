import characterScript from "../../examples/character.js?raw";
import driveScript from "../../examples/vehicle.js?raw";
import { useEffect, useRef, useState } from "react";
import { EditorView, basicSetup } from "codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import { autocompletion } from "@codemirror/autocomplete";
import { exportGLTF } from "./io";
import type { Doc } from "./types";
import { scriptObjects, methods, type applyCommands } from "./automate";
import { useLumen } from "./store";

const example = `// Build a staircase of editable cubes
for (let i = 0; i < 6; i++) {
  lumen.primitive("cube", "Step " + (i+1), [i*2, i, 0]);
}
console.log("Created six steps");`;

export default function Automate({ close }: { close: () => void }) {
  const host = useRef<HTMLDivElement>(null);
  const editor = useRef<EditorView | null>(null);
  const worker = useRef<Worker | null>(null);
  const [output, setOutput] = useState("Ready. A successful run is one undo step.");
  const cancel = useRef<() => void>(() => {});
  const [apiQuery, search] = useState("");
  const [seconds, setSeconds] = useState(1.5);
  const [query, setQuery] = useState("");
  const [download, setDownload] = useState<Doc>();
  const [archive, saveArchive] = useState<Blob>();
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("Staircase");
  const [scripts, setScripts] = useState<Record<string, string>>(() =>
    JSON.parse(localStorage.getItem("lumen.macros") || "{}"),
  );
  useEffect(() => {
    const view = new EditorView({
      parent: host.current!,
      doc: localStorage.getItem("lumen.draft") ?? example,
      extensions: [
        basicSetup,
        javascript(),
        oneDark,
        autocompletion({
          override: [
            (ctx) => {
              const param = ctx.matchBefore(/lumen\.\w+\([^()]*\{[^{}]*$/);
              if (param) {
                const method = methods.find(([key]) => param.text.startsWith("lumen." + key + "("));
                const fields = method?.[1].match(/\{([^}]+)\}/)?.[1].split(",");
                const word = ctx.matchBefore(/\w*/)!;
                if (fields)
                  return {
                    from: word.from,
                    options: fields.map((field) => ({ label: field.split(":")[0].trim() + ": " })),
                  };
              }
              const m = ctx.matchBefore(/lumen\.\w*/);
              if (!m) return null;
              return { from: m.from + 6, options: methods.map(([label, detail]) => ({ label, detail })) };
            },
          ],
        }),
      ],
    });
    editor.current = view;
    return () => {
      cancel.current();
      try {
        localStorage.setItem("lumen.draft", view.state.doc.toString());
      } catch {}
      view.destroy();
    };
  }, []);
  function run() {
    setDownload(undefined);
    saveArchive(undefined);
    const before = useLumen.getState();
    const w = new Worker(new URL("./automate.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    setBusy(true);
    setOutput("Running…");
    const finish = (text: string) => {
      if (worker.current !== w) return;
      clearTimeout(timer);
      w.terminate();
      worker.current = null;
      setBusy(false);
      setOutput(text);
    };
    const task = new AbortController();
    cancel.current = () => {
      task.abort();
      finish("Cancelled. No changes applied.");
    };
    const timer = window.setTimeout(() => finish("Script timed out. No changes applied."), seconds * 1000 + 6000);
    w.onerror = (e) => finish(e.message || "Could not start the script worker.");
    w.onmessage = async ({ data }) => {
      if (worker.current !== w) return;
      try {
        if (data.progress) {
          setOutput(data.progress);
          return;
        }
        if (data.error) throw Error(data.error);
        let zip: Blob | undefined;
        if (data.previews) {
          clearTimeout(timer);
          setOutput("Preparing previews…");
          const { renderViews } = await import("./previews");
          const bytes = await renderViews(data.doc, data.previews, task.signal, (text) => {
            if (worker.current === w) setOutput(text);
          });
          if (worker.current !== w) return;
          zip = new Blob([bytes as BlobPart], { type: "application/zip" });
        }
        const now = useLumen.getState();
        if (now.revision !== before.revision || now.doc !== before.doc) throw Error("Scene changed. Run again.");
        const { doc, log, edited, selection, download, pivot, mergedId } = data as ReturnType<
          typeof applyCommands
        >;
        const remaining = new Set(doc.objects.map((o) => o.id));
        const kept = now.selectedIds.filter((id) => remaining.has(id));
        if (edited) now.beginChange();
        if (edited || selection)
          useLumen.setState({
            ...(edited
              ? {
                  doc,
                  revision: now.revision + 1,
                  status: "Script applied.",
                  playing: false,
                  preview: false,
                  ...data.playback,
                }
              : {}),
            ...(kept.length !== now.selectedIds.length || (now.activeId && !remaining.has(now.activeId))
              ? { selectedIds: kept, activeId: kept[0] ?? null, mode: "object" as const, tool: "select" as const }
              : {}),
            ...(now.isolated
              ? {
                  isolated: now.isolated.some((id) => remaining.has(id))
                    ? now.isolated.filter((id) => remaining.has(id))
                    : null,
                }
              : {}),
            ...(now.shot && !remaining.has(now.shot) ? { shot: undefined } : {}),
            ...(now.inset && !remaining.has(now.inset) ? { inset: undefined } : {}),
            ...(pivot ? { pivot: "cursor" as const } : {}),
            selVerts: selection?.selVerts ?? [],
            selEdges: selection?.selEdges ?? [],
            selFaces: selection?.selFaces ?? [],
            ...(mergedId
              ? {
                  activeId: mergedId,
                  selectedIds: [mergedId],
                  mode: "object" as const,
                  tool: "select" as const,
                  isolated: null,
                }
              : {}),
            ...(selection
              ? {
                  selectedIds: [selection.id],
                  activeId: selection.id,
                  mode: "edit" as const,
                  elem: selection.elem,
                  tool: "select" as const,
                }
              : {}),
          });
        if (zip) {
          saveArchive(zip);
          log.push("Preview ZIP ready.");
        }
        if (download) setDownload(doc);
        finish(
          [
            ...log,
            ...data.warnings,
            edited ? "Applied. Undo with Edit → Undo." : selection ? "Selection updated." : "No changes.",
          ].join("\n"),
        );
      } catch (e) {
        finish(String(e));
      }
    };
    w.postMessage({
      doc: before.doc,
      folders: before.doc.folders,
      timeout: seconds * 1000,
      code: editor.current!.state.doc.toString(),
      objects: scriptObjects(before.doc, before.selectedIds),
    });
  }
  return (
    <div className="lm-overlay">
      <section className="lm-dialog lm-automate">
        <header className="lm-row">
          <h2>Lumen Automate</h2>
          <select
            aria-label="Insert example"
            value=""
            disabled={busy}
            onChange={(e) => {
              const view = editor.current!;
              const code = e.target.value === "rig" ? characterScript : driveScript;
              view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
            }}
          >
            <option value="" disabled>
              Examples
            </option>
            <option value="rig">Rig character</option>
            <option value="car">Drive vehicle</option>
          </select>
          <div className="lm-spacer" />
          <button className="lm-chip" onClick={close}>
            Close
          </button>
        </header>
        <div className="lm-row">
          <input
            className="lm-field"
            aria-label="Macro name"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <button
            className="lm-chip"
            disabled={!name.trim()}
            onClick={() => {
              const next = { ...scripts, [name]: editor.current!.state.doc.toString() };
              try {
                localStorage.setItem("lumen.macros", JSON.stringify(next));
                setScripts(next);
                setOutput("Saved locally.");
              } catch {
                setOutput("Could not save. Check browser storage.");
              }
            }}
          >
            Save macro
          </button>
          <input
            className="lm-field"
            type="search"
            placeholder="Find macros"
            aria-label="Find macros"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <select
            aria-label="Load macro"
            className="lm-field"
            value=""
            onChange={(e) => {
              const key = e.target.value;
              const view = editor.current!;
              view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: scripts[key] } });
              setName(key);
              setDownload(undefined);
              saveArchive(undefined);
            }}
          >
            <option disabled value="">
              Load macro
            </option>
            {Object.keys(scripts)
              .filter((k) => k.toLowerCase().includes(query.toLowerCase()))
              .sort()
              .map((k) => (
                <option key={k}>{k}</option>
              ))}
          </select>
        </div>
        <div ref={host} />
        <div className="lm-row">
          <button className="lm-chip on" disabled={busy} onClick={run}>
            Run script
          </button>
          <button
            className="lm-chip"
            onClick={() => {
              const a = document.createElement("a");
              a.download = (name.trim() || "macro") + ".js";
              a.href = URL.createObjectURL(
                new Blob([editor.current!.state.doc.toString()], { type: "text/javascript" }),
              );
              a.click();
              setTimeout(() => URL.revokeObjectURL(a.href), 5000);
            }}
          >
            Export JS
          </button>
          <label className="lm-chip">
            Import JS
            <input
              hidden
              type="file"
              accept=".js,.txt"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                if (file.size > 500000) {
                  setOutput("Choose a macro up to 500 KB.");
                  return;
                }
                const code = await file.text(),
                  view = editor.current;
                if (!view) return;
                view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: code } });
                setDownload(undefined);
                saveArchive(undefined);
                setName(file.name.replace(/\.(js|txt)$/i, ""));
                setOutput("Loaded for review. Run script applies changes.");
              }}
            />
          </label>
          <label>
            Script limit{" "}
            <select
              className="lm-field"
              value={seconds}
              onChange={(e) => setSeconds(+e.target.value)}
              disabled={busy}
            >
              {[0.5, 1.5, 3, 5, 10, 20, 30].map((n) => (
                <option key={n} value={n}>
                  {n} s
                </option>
              ))}
            </select>
          </label>
          {busy && (
            <button className="lm-chip" onClick={() => cancel.current()}>
              Cancel run
            </button>
          )}
          {archive && (
            <button
              className="lm-chip on"
              onClick={() => {
                const a = document.createElement("a");
                a.href = URL.createObjectURL(archive);
                a.download = "Lumen-previews.zip";
                a.click();
                setTimeout(() => URL.revokeObjectURL(a.href), 30000);
              }}
            >
              Download previews
            </button>
          )}
          {download && (
            <button
              className="lm-chip on"
              onClick={() => exportGLTF(download, true).catch((e) => setOutput(String(e)))}
            >
              Download scene GLB
            </button>
          )}
        </div>
        <pre role="status">{output}</pre>
        <details>
          <summary>API reference</summary>
          <p>
            Type lumen. for suggestions. Each object includes its original flat vertices. Faces use zero-based
            indices. Commands apply in order after the script finishes. Use <code>"$last"</code> as the ID of the
            most recently created or merged object. Folder commands accept IDs, @name or $lastFolder. Generator
            parameters are count, width, height, detail and seed.
          </p>
          <input placeholder="Search commands" value={apiQuery} onChange={(e) => search(e.target.value)} />
          {methods
            .filter((row) => row.join(" ").toLowerCase().includes(apiQuery.toLowerCase()))
            .map(([k, desc]) => (
              <div key={k}>
                <code>lumen.{desc}</code>
              </div>
            ))}
          <p>Primitive types include cube, sphere, cylinder, plane, cone, capsule, rounded and torus.</p>
        </details>
      </section>
    </div>
  );
}
