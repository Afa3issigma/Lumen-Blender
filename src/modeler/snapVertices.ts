import { Matrix4, Vector3 } from "three";
import { shrinkwrap } from "./creation";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import { cloneMesh, transformMesh, type PolyMesh } from "./mesh";
import type { Doc, SceneObject } from "./types";
export function snapVertices(d: Doc, o: SceneObject, m: PolyMesh, target: string, indices: number[]) {
  const other = d.objects.find((x) => x.id === target);
  if (!other?.geometryId || other.id === o.id || o.locked)
    throw Error("Choose a different target and an unlocked source.");
  const matrix = new Matrix4().fromArray(objectMatrixElements(o, d));
  if (!matrix.determinant()) throw Error("Restore nonzero scale before snapping.");
  const points = indices.flatMap((i) =>
    new Vector3()
      .fromArray(m.pos, 3 * i)
      .applyMatrix4(matrix)
      .toArray(),
  );
  const surface = transformMesh(evaluateMesh(other, d), objectMatrixElements(other, d));
  const snapped = shrinkwrap({ pos: points, faces: [] }, surface, 1, 0),
    out = cloneMesh(m);
  matrix.invert();
  indices.forEach((idx, i) =>
    new Vector3()
      .fromArray(snapped.pos, 3 * i)
      .applyMatrix4(matrix)
      .toArray(out.pos, 3 * idx),
  );
  return out;
}
