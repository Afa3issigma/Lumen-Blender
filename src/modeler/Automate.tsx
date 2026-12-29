import { useEffect, useRef, useState } from "react";
import { EditorView, basicSetup } from "codemirror";
import { javascript } from "@codemirror/lang-javascript";
import { oneDark } from "@codemirror/theme-one-dark";
import { autocompletion } from "@codemirror/autocomplete";
import { applyCommands, methods } from "./automate";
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
      worker.current?.terminate();
      try {
        localStorage.setItem("lumen.draft", view.state.doc.toString());
      } catch {}
      view.destroy();
    };
  }, []);
  function run() {
    const before = useLumen.getState();
    const w = new Worker(new URL("./automate.worker.ts", import.meta.url), { type: "module" });
    worker.current = w;
    setBusy(true);
    setOutput("Running…");
    const finish = (text: string) => {
      clearTimeout(timer);
      w.terminate();
      worker.current = null;
      setBusy(false);
      setOutput(text);
    };
    const timer = window.setTimeout(() => finish("Script timed out. No changes applied."), 6000);
    w.onerror = (e) => finish(e.message || "Could not start the script worker.");
    w.onmessage = ({ data }) => {
      try {
        if (data.error) throw Error(data.error);
        const now = useLumen.getState();
        if (now.revision !== before.revision || now.doc !== before.doc) throw Error("Scene changed. Run again.");
        const { doc, log, edited } = applyCommands(now.doc, data.commands);
        if (edited) {
          now.beginChange();
          useLumen.setState({
            doc,
            revision: now.revision + 1,
            status: "Script applied.",
            selVerts: [],
            selEdges: [],
            selFaces: [],
          });
        }
        finish([...log, edited ? "Applied. Undo with Edit → Undo." : "No changes."].join("\n"));
      } catch (e) {
        finish(String(e));
      }
    };
    w.postMessage({
      code: editor.current!.state.doc.toString(),
      objects: before.doc.objects.map(({ id, name, position, kind, geometryId, rotation, scale }) => ({
        rotation,
        scale,
        faces: geometryId ? before.doc.geometries[geometryId]?.mesh.faces : undefined,
        id,
        name,
        position,
        kind,
        selected: before.selectedIds.includes(id),
        vertices: geometryId ? before.doc.geometries[geometryId]?.mesh.pos : undefined,
      })),
    });
  }
  return (
    <div className="lm-overlay">
      <section className="lm-dialog lm-automate">
        <header className="lm-row">
          <h2>Lumen Automate</h2>
          <div className="lm-spacer" />
          <button className="lm-chip" onClick={close}>
            Close
          </button>
        </header>
        <div className="lm-row">
          <input className="lm-field" aria-label="Macro name" value={name} onChange={(e) => setName(e.target.value)} />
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
          <select
            aria-label="Load macro"
            className="lm-field"
            value=""
            onChange={(e) => {
              const key = e.target.value;
              const view = editor.current!;
              view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: scripts[key] } });
              setName(key);
            }}
          >
            <option disabled value="">
              Load macro
            </option>
            {Object.keys(scripts).map((k) => (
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
                setName(file.name.replace(/\.(js|txt)$/i, ""));
                setOutput("Loaded for review. Run script applies changes.");
              }}
            />
          </label>
          JavaScript · 1.5 s execution limit
        </div>
        <pre role="status">{output}</pre>
        <details>
          <summary>API reference</summary>
          <p>
            Type lumen. for suggestions. Each object includes its original flat vertices. Faces use zero-based indices.
            Commands apply in order after the script finishes. Use <code>"$last"</code> as the ID of the most recently
            created object. Generator parameters are count, width, height, detail and seed.
          </p>
          {methods.map(([k, desc]) => (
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
