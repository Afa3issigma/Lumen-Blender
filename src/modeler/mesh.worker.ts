import { catmullClark, laplacianSmooth, weld, type PolyMesh } from "./mesh";

type Job =
  | { id: number; op: "weld"; mesh: PolyMesh; tol: number }
  | { id: number; op: "smooth"; mesh: PolyMesh; factor: number; iterations: number }
  | { id: number; op: "subdiv"; mesh: PolyMesh; levels: number };

self.onmessage = (event: MessageEvent<Job>) => {
  const job = event.data;
  try {
    let mesh = job.mesh;
    self.postMessage({stage:"Processing "+(mesh.pos.length/3).toLocaleString()+" vertices"});
    if (job.op === "weld") mesh = weld(mesh, job.tol);
    if (job.op === "smooth") mesh = laplacianSmooth(mesh, null, job.factor, job.iterations);
    if (job.op === "subdiv") {
      const levels = Math.max(1, Math.min(3, job.levels));
      for (let i = 0; i < levels; i++) mesh = catmullClark(mesh);
    }
    self.postMessage({stage:"Returning "+mesh.faces.length.toLocaleString()+" faces"});
    self.postMessage({ id: job.id, ok: true, mesh });
  } catch (err) {
    self.postMessage({ id: job.id, ok: false, error: err instanceof Error ? err.message : "Worker failed" });
  }
};
