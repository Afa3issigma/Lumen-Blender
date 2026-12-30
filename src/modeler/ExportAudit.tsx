import { useEffect, useState, useRef } from "react";
import { useLumen } from "./store";
import type { inspectExport } from "./exportAudit";
export function ExportAudit({ ids }: { ids?: string[] }) {
  const revision = useLumen((s) => s.revision);
  const [result, set] = useState<ReturnType<typeof inspectExport>>(),
    [status, report] = useState("");
  const job = useRef<Worker | null>(null);
  function stop() {
    job.current?.terminate();
    job.current = null;
  }
  useEffect(() => {
    set(undefined);
    report("");
    return stop;
  }, [revision, ids]);
  function check() {
    set(undefined);
    report("Checking geometry…");
    try {
      const worker = new Worker(new URL("./exportAudit.worker.ts", import.meta.url), { type: "module" });
      job.current = worker;
      worker.onmessage = ({ data }) => {
        if (worker !== job.current) return;
        if (data.total) {
          report("Checked " + data.done + " / " + data.total);
          return;
        }
        stop();
        set(data.result);
        report(data.error ?? "");
      };
      worker.onerror = () => {
        stop();
        report("Check failed. Try a smaller selection.");
      };
      worker.postMessage({ doc: useLumen.getState().doc, ids });
    } catch (e) {
      stop();
      report(String(e));
    }
  }
  return (
    <section className="lm-block">
      {job.current ? (
        <button
          className="lm-chip"
          onClick={() => {
            stop();
            report("Check cancelled.");
          }}
        >
          Cancel check
        </button>
      ) : (
        <button className="lm-chip" onClick={check}>
          Check GLB export
        </button>
      )}{" "}
      <span role="status">{status}</span>
      {result && (
        <>
          <p>
            {result.base.toLocaleString()} base vertices · {result.evaluated.toLocaleString()} after modifiers · ~
            {result.vertices.toLocaleString()} GLB vertices
          </p>
          <small>
            Hard normals and UV seams can split shared vertices. Separate material primitives may add splits. Failed
            meshes are excluded from the estimate.
          </small>
          {result.issues.map((msg, i) => (
            <p key={i} style={{ color: "#ffc27d" }}>
              {msg}
            </p>
          ))}
        </>
      )}
    </section>
  );
}
