import { useLumen } from "./store";
import { initialBevel, previewBevel } from "./edgeBevel";

export function BevelPanel() {
  const s = useLumen();
  const options = s.bevelSettings ?? initialBevel;
  const result = previewBevel(s);
  function close() {
    s.patchUi({ tool: "select" });
  }
  function apply() {
    if (!result?.mesh) return;
    s.editMesh(() => result.mesh!, "Beveled selected edges.");
    if (useLumen.getState().revision !== s.revision) {
      s.clearElementSelection();
      close();
    }
  }
  return (
    <section className="lm-bevel" aria-label="Selected edge bevel">
      <b>
        Bevel · {s.selEdges.length} {s.selEdges.length === 1 ? "edge" : "edges"}
      </b>
      {(["width", "segments", "profile"] as const).map((k) => (
        <label key={k}>
          {k}
          <input
            aria-label={"Bevel " + k}
            className="lm-field"
            type={k === "width" ? "number" : "range"}
            min={k === "segments" ? 1 : 0}
            step={k === "segments" ? 1 : 0.01}
            max={k === "width" ? undefined : k === "segments" ? 16 : 1}
            value={options[k]}
            onChange={(e) => s.patchUi({ bevelSettings: { ...options, [k]: Number(e.target.value) } })}
          />
          {k !== "width" && <output>{options[k]}</output>}
        </label>
      ))}
      {result?.error ? (
        <span role="alert">{result.error}</span>
      ) : !result ? (
        <span>Select edges. Shift-click to add or remove.</span>
      ) : (
        <span>Base mesh preview · local units</span>
      )}
      <div>
        <button className="lm-chip on" disabled={!result?.mesh} onClick={apply}>
          Apply bevel
        </button>{" "}
        <button className="lm-chip" onClick={close}>
          Cancel
        </button>
      </div>
    </section>
  );
}
