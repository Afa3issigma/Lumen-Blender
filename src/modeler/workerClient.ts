import { catmullClark, laplacianSmooth, weld, type PolyMesh } from "./mesh";

type Reply = { id: number; ok: boolean; mesh?: PolyMesh; error?: string };

let worker: Worker | null = null;
let seq = 1;
const pending = new Map<number, { resolve: (m: PolyMesh) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (typeof Worker === "undefined") return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./mesh.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (event: MessageEvent<Reply>) => {
      const job = pending.get(event.data.id);
      if (!job) return;
      pending.delete(event.data.id);
      if (event.data.ok && event.data.mesh) job.resolve(event.data.mesh);
      else job.reject(new Error(event.data.error || "Background mesh task failed."));
    };
    return worker;
  } catch {
    return null;
  }
}

function call(message: object, fallback: () => PolyMesh): Promise<PolyMesh> {
  const w = getWorker();
  if (!w) return Promise.resolve(fallback());
  const id = seq++;
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject });
    w.postMessage({ ...message, id });
    setTimeout(() => {
      if (!pending.has(id)) return;
      pending.delete(id);
      try {
        resolve(fallback());
      } catch (err) {
        reject(err instanceof Error ? err : new Error("Mesh task failed"));
      }
    }, 20000);
  });
}

export function heavySubdiv(mesh: PolyMesh, levels: number): Promise<PolyMesh> {
  if (mesh.faces.length < 1500) {
    let current = mesh;
    for (let i = 0; i < levels; i++) current = catmullClark(current);
    return Promise.resolve(current);
  }
  return call({ op: "subdiv", mesh, levels }, () => {
    let current = mesh;
    for (let i = 0; i < levels; i++) current = catmullClark(current);
    return current;
  });
}

export function heavyWeld(mesh: PolyMesh, tol: number): Promise<PolyMesh> {
  if (mesh.pos.length < 9000) return Promise.resolve(weld(mesh, tol));
  return call({ op: "weld", mesh, tol }, () => weld(mesh, tol));
}

export function heavySmooth(mesh: PolyMesh, factor: number, iterations: number): Promise<PolyMesh> {
  if (mesh.pos.length < 9000) return Promise.resolve(laplacianSmooth(mesh, null, factor, iterations));
  return call({ op: "smooth", mesh, factor, iterations }, () => laplacianSmooth(mesh, null, factor, iterations));
}
