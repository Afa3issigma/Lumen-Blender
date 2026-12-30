import { useLumen } from "./store";
import type { PolyMesh } from "./mesh";

export function startMeshJob(op: "weld" | "subdiv" | "smooth") {
  const s = useLumen.getState(),
    obj = s.doc.objects.find((o) => o.id === s.activeId);
  if (s.meshTask) return s.setError("Finish or cancel the current mesh operation first.");
  if (!obj?.geometryId || obj.locked) return s.setError("Choose an unlocked mesh.");
  const mesh = s.doc.geometries[obj.geometryId].mesh;
  if (op !== "smooth" && (mesh.mask?.some(Boolean) || mesh.uvs || mesh.seams?.length))
    return s.setError("This operation changes topology. Use a mesh without UVs, seams or a sculpt mask.");
  const label = { weld: "Weld", subdiv: "Subdivision", smooth: "Smoothing" }[op];
  let worker: Worker | undefined;
  function stop() {
    worker?.terminate();
    worker = undefined;
    s.patchUi({ meshTask: undefined });
  }
  function fail(message: string) {
    stop();
    s.setError(message);
  }
  function progress(stage: string) {
    s.patchUi({
      meshTask: {
        label: label + " · " + stage,
        cancel: () => {
          stop();
          s.setStatus("Cancelled. Mesh unchanged.");
        },
      },
    });
  }
  try {
    worker = new Worker(new URL("./mesh.worker.ts", import.meta.url), { type: "module" });
    progress("Preparing " + mesh.faces.length.toLocaleString() + " faces");
    worker.onmessage = ({ data }: { data: { stage?: string; mesh?: PolyMesh; error?: string } }) => {
      if (!worker) return;
      if (data.stage) return progress(data.stage);
      const result = data.mesh;
      if (!result) return fail(data.error ?? "Mesh operation failed.");
      const now = useLumen.getState();
      if (now.revision !== s.revision || now.activeId !== obj.id || now.doc !== s.doc)
        return fail("Scene or selection changed. Mesh result discarded.");
      stop();
      now.editMesh(() => result, label + " complete.");
    };
    worker.onerror = () => fail("Mesh worker failed. Your scene is unchanged.");
    worker.postMessage({ op, mesh, tol: 0.001, factor: 0.5, iterations: 2, levels: 1, id: 1 });
  } catch (err) {
    fail(String(err));
  }
}
