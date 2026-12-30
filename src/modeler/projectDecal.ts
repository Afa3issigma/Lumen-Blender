import { DecalGeometry } from "three/examples/jsm/geometries/DecalGeometry.js";
import { Vector3, Euler, Quaternion, Mesh } from "three";
import { faceCentroid, faceNormal, type PolyMesh } from "./mesh";
import { geometryToPoly, indexedGeometry } from "./interchange";
export function projectDecal(m: PolyMesh, face: number, width: number, aspect: number, angle: number) {
  const f = m.faces[face];
  if (!f || width <= 0 || aspect <= 0 || ![width, aspect, angle].every(Number.isFinite))
    throw Error("Choose a face and a positive decal size.");
  const p = new Vector3(...faceCentroid(m, f)),
    n = new Vector3(...faceNormal(m, f)),
    axis = new Vector3(0, 0, 1);
  const q = new Quaternion()
    .setFromUnitVectors(axis, n)
    .multiply(new Quaternion().setFromAxisAngle(axis, (angle * Math.PI) / 180));
  const base = new Mesh(indexedGeometry(m, false));
  const decal = new DecalGeometry(
    base,
    p,
    new Euler().setFromQuaternion(q),
    new Vector3(width, width * aspect, width * 0.45),
  );
  try {
    const positions = decal.attributes.position;
    const index: number[] = [];
    for (let i = 0; i < positions.count; i += 3) {
      const point = (j: number) => new Vector3().fromBufferAttribute(positions, i + j);
      const a = point(0),
        b = point(1),
        c = point(2);
      if (b.sub(a).cross(c.sub(a)).dot(n) > 1e-12) index.push(i, i + 1, i + 2);
    }
    if (!index.length) throw Error("No front-facing surface at this decal size.");
    decal.setIndex(index);
    decal.translate(...n.multiplyScalar(width * 0.0006).toArray());
    const clipped = decal.toNonIndexed();
    try {
      return geometryToPoly(clipped);
    } finally {
      clipped.dispose();
    }
  } finally {
    decal.dispose();
    base.geometry.dispose();
    if (!Array.isArray(base.material)) base.material.dispose();
  }
}
