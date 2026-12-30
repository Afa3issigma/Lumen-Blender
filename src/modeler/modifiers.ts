import {generate} from "./generator";
import {geometryGraph,shrinkwrap} from "./creation";
import * as THREE from "three";
import { ADDITION, Brush, SUBTRACTION, Evaluator, INTERSECTION } from "three-bvh-csg";
import {
  arrayMesh,
  bevelAll,
  catmullClark,
  decimate,
  displace,
  laplacianSmooth,
  meshFromBuffers,
  mirrorMesh,
  simpleDeform,
  solidify,
  triangulateMesh,
  type PolyMesh,
} from "./mesh";
import type { Modifier, SceneObject } from "./types";

const evaluator = new Evaluator();
evaluator.attributes=["position","normal"];
evaluator.useGroups=false;

function axisIndex(axis: Modifier["axis"]): 0 | 1 | 2 {
  if (axis === "y") return 1;
  if (axis === "z") return 2;
  return 0;
}

export function applyModifier(mod: Modifier, mesh: PolyMesh, resolveTarget: (id: string) => PolyMesh | null): PolyMesh {
  if (!mod.enabled) return mesh;
  switch (mod.type) {
    case "geometry": return mod.recipe?generate(mod.recipe):geometryGraph(mesh,mod.graph??[],mod.output??0);
    case "shrinkwrap": {
      if(!mod.targetId)return mesh;
      const target=resolveTarget(mod.targetId);
      if(!target)throw Error("Choose an existing shrinkwrap target.");
      return shrinkwrap(mesh,target,mod.strength??1,mod.amount??0);
    }
    case "subsurf": {
      let current = mesh;
      const levels = Math.max(0, Math.min(3, mod.levels ?? 1));
      for (let i = 0; i < levels; i++) current = catmullClark(current);
      return current;
    }
    case "mirror":
      return mirrorMesh(mesh, axisIndex(mod.axis), 1e-4);
    case "array":
      return arrayMesh(mesh, mod.count ?? 3, mod.offset ?? [2.2, 0, 0]);
    case "bevel":
      return bevelAll(mesh, Math.max(0, mod.amount ?? 0.08),mod.segments,mod.profile);
    case "solidify":
      return solidify(mesh, mod.thickness ?? 0.1);
    case "smooth":
      return laplacianSmooth(mesh, null, mod.strength ?? 0.5, Math.max(1, Math.min(10, mod.iterations ?? 1)));
    case "decimate":
      return decimate(mesh, mod.ratio ?? 0.5);
    case "displace":
      return displace(mesh, mod.strength ?? 0.15, mod.scale ?? 1);
    case "triangulate":
      return triangulateMesh(mesh);
    case "deform":
      return simpleDeform(mesh, mod.deform ?? "bend", mod.angle ?? 0.6, axisIndex(mod.axis));
    case "boolean":
      return applyBoolean(mesh, mod, resolveTarget);
    default:
      return mesh;
  }
}

function toGeometry(mesh: PolyMesh): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const f of mesh.faces) {
    if (f.length < 3) continue;
    for (let k = 1; k < f.length - 1; k++) {
      const base = positions.length / 3;
      for (const idx of [f[0], f[k], f[k + 1]]) {
        positions.push(mesh.pos[idx * 3], mesh.pos[idx * 3 + 1], mesh.pos[idx * 3 + 2]);
      }
      indices.push(base, base + 1, base + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

function applyBoolean(mesh: PolyMesh, mod: Modifier, resolveTarget: (id: string) => PolyMesh | null): PolyMesh {
  if (!mod.targetId) return mesh;
  const other = resolveTarget(mod.targetId);
  if (!other || other.faces.length === 0 || mesh.faces.length === 0) throw Error("Select a second mesh with faces for the Boolean.");
  const op = mod.operation === "union" ? ADDITION : mod.operation === "intersection" ? INTERSECTION : SUBTRACTION;
  try {
    const brushA = new Brush(toGeometry(mesh));
    const brushB = new Brush(toGeometry(other));
    brushA.updateMatrixWorld();
    brushB.updateMatrixWorld();
    const result = evaluator.evaluate(brushA, brushB, op);
    const geo = result.geometry;
    const pos = geo.getAttribute("position");
    if (!pos || pos.count < 3) {
      throw new Error("Boolean produced an empty shape.");
    }
    const index = geo.getIndex();
    const out = meshFromBuffers(pos.array as ArrayLike<number>, index ? (index.array as ArrayLike<number>) : null);
    geo.dispose();
    return out;
  } catch (err) {
    const message = err instanceof Error ? err.message : "Boolean failed";
    throw new Error(
      `${message} Booleans work best when both shapes are solid, closed, and overlapping. Try moving them so they intersect.`,
    );
  }
}

export function modifierSummary(mod: Modifier, objects: SceneObject[]): string {
  switch (mod.type) {
    case "geometry":return "Branch from any earlier result. Apply to edit the generated vertices.";
    case "shrinkwrap":return "Projects each vertex onto the closest point on the target surface.";
    case "subsurf":
      return `Smooths the shape by subdividing it ${mod.levels ?? 1} time(s). The original stays editable.`;
    case "mirror":
      return `Mirrors across the ${mod.axis ?? "x"} axis and welds the center. Model one half.`;
    case "array":
      return `Repeats the shape ${mod.count ?? 3} times.`;
    case "bevel":
      return "Chamfers every edge so corners are less sharp.";
    case "solidify":
      return `Gives flat faces a thickness of ${mod.thickness ?? 0.1}.`;
    case "boolean": {
      const target = objects.find((o) => o.id === mod.targetId);
      return `${mod.operation ?? "difference"} with ${target?.name ?? "another object"}. Both should be closed solids.`;
    }
    case "decimate":
      return `Reduces detail to about ${Math.round((mod.ratio ?? 0.5) * 100)}% of the vertices.`;
    case "displace":
      return "Pushes the surface in and out with noise.";
    case "smooth":
      return "Relaxes vertices toward their neighbors.";
    case "triangulate":
      return "Converts every face into triangles.";
    case "deform":
      return `${mod.deform ?? "bend"} deformation around the ${mod.axis ?? "x"} axis.`;
    default:
      return "";
  }
}
