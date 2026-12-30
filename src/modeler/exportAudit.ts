import type { Doc } from "./types";
import { evaluateMesh } from "./evaluate";
import { ancestors } from "./hierarchy";
import { indexedGeometry } from "./interchange";
import { exportDocument, validateBinding } from "./skin";

export function inspectExport(input: Doc, ids?: string[], progress?: (done: number, total: number) => void) {
  const doc = exportDocument(input, ids),
    byId = new Map(doc.objects.map((o) => [o.id, o]));
  const selected = ids && new Set(ids);
  const targets = doc.objects.filter((o) => o.kind === "mesh" && o.visible && (!selected || selected.has(o.id)));
  let base = 0,
    vertices = 0,
    evaluated = 0;
  const issues: string[] = [];
  for (const [i, o] of targets.entries()) {
    const warn = (message: string) => issues.push(o.name + " · " + message);
    try {
      if (ancestors(o, byId).some((p) => !p.visible)) {
        warn("Hidden parent. Show the parent to include this mesh.");
        continue;
      }
      const asset = doc.geometries[o.geometryId!];
      if (!asset) throw Error("Missing geometry.");
      base += asset.mesh.pos.length / 3;
      if (o.cache) warn("Simulation cache omitted. Save a .lumen project to keep it.");
      if (o.shapes?.length) warn("Shape weights become static. Save a project to keep animation.");
      if (o.faceMaterials) warn("Use GLB or glTF for face materials. USDZ requires one material per mesh.");
      if (
        o.jointBinding &&
        o.modifiers.some(
          (m) => m.enabled && !["shrinkwrap", "smooth", "displace", "deform", "triangulate"].includes(m.type),
        )
      )
        throw Error("Disable topology modifiers on this skin.");
      const mesh = evaluateMesh(o, doc, { applySkin: !o.jointBinding });
      if (o.jointBinding) validateBinding(o.jointBinding, mesh.pos.length / 3, byId);
      if (asset.mesh.uvs && !mesh.uvs) throw Error("A modifier removes UVs. Apply it and unwrap again.");
      evaluated += mesh.pos.length / 3;
      const geometry = indexedGeometry(mesh, o.smooth);
      vertices += geometry.getAttribute("position").count;
      geometry.dispose();
    } catch (e) {
      warn("Cannot export. " + (e as Error).message);
    } finally {
      progress?.(i + 1, targets.length);
    }
  }
  return { base, vertices, evaluated, issues };
}
