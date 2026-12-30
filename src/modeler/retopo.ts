import { voxelRemesh } from "./remesh";
import { shrinkwrap } from "./creation";
import { auditSurface } from "./audit";
import type { PolyMesh } from "./mesh";
export function retopologize(mesh: PolyMesh, target: number) {
  if (!Number.isInteger(target) || target < 250 || target > 18000) throw Error("Target 250–18,000 quads.");
  if (auditSurface(mesh).open) throw Error("Retopology needs a closed mesh.");
  let resolution = Math.round(Math.sqrt(target / 6));
  let best = voxelRemesh(mesh, resolution);
  for (let i = 0; i < 2; i++) {
    const next = Math.max(6, Math.min(56, Math.round(resolution * Math.sqrt(target / best.faces.length))));
    if (next === resolution) break;
    const candidate = voxelRemesh(mesh, next);
    if (Math.abs(candidate.faces.length - target) >= Math.abs(best.faces.length - target)) break;
    best = candidate;
    resolution = next;
  }
  return shrinkwrap(best, mesh, 0.85, 0);
}
