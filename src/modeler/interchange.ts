import * as THREE from "three";
import { buildRenderArrays, validateMesh, type PolyMesh } from "./mesh";

export function geometryToPoly(geo: THREE.BufferGeometry): PolyMesh {
  const p = geo.getAttribute("position");
  const uv = geo.getAttribute("uv");
  if (!p || p.itemSize !== 3 || p.count > 400000) throw Error("Missing positions or more than 400,000 vertices.");
  const count = geo.index?.count ?? p.count;
  if (!count || count % 3) throw Error("Expected complete triangles.");
  const mesh: PolyMesh = { pos: [], faces: [] };
  // Triangle soups have no connectivity. Join exact positions only, retaining UVs per corner.
  const unique = new Map<string, number>();
  const remap: number[] = [];
  for (let i = 0; i < p.count; i++) {
    const point = [p.getX(i), p.getY(i), p.getZ(i)];
    if (!geo.index && !geo.hasAttribute("skinIndex")) {
      const key = point.join("/");
      const prior = unique.get(key);
      if (prior !== undefined) {
        remap.push(prior);
        continue;
      }
      unique.set(key, mesh.pos.length / 3);
      remap.push(mesh.pos.length / 3);
    }
    mesh.pos.push(...point);
  }
  for (let i = 0; i < count; i += 3) {
    mesh.faces.push([i, i + 1, i + 2].map((j) => geo.index?.getX(j) ?? remap[j] ?? j));
  }
  const err = validateMesh(mesh);
  if (err) throw Error(err);
  if (uv)
    mesh.uvs = mesh.faces.map((face, f) =>
      face.map((v, c) => {
        const i = geo.index ? v : f * 3 + c;
        const pair = [uv.getX(i), uv.getY(i)];
        if (!pair.every(Number.isFinite)) throw Error("Invalid UV coordinates.");
        return pair;
      }),
    );
  return mesh;
}

// Reuse corners only when source topology, shading and texture coordinates agree.
export function indexedGeometry(mesh: PolyMesh, smooth: boolean, sourceVertices?: number[]) {
  const err = validateMesh(mesh);
  if (err || !mesh.faces.length) throw Error(err || "No faces to export.");
  if (
    mesh.uvs &&
    (mesh.uvs.length !== mesh.faces.length ||
      mesh.faces.some(
        (face, i) =>
          mesh.uvs?.[i]?.length !== face.length ||
          mesh.uvs[i].some((pair) => pair.length !== 2 || !pair.every(Number.isFinite)),
      ))
  )
    throw Error("UVs no longer match the faces. Unwrap the mesh before exporting.");
  const { positions, normals, uvs } = buildRenderArrays(mesh, smooth, false);
  const indices: number[] = [];
  const seen = new Map<string, number>();
  let corner = 0;
  for (const face of mesh.faces) {
    for (let k = 1; k < face.length - 1; k++) {
      for (const v of [face[0], face[k], face[k + 1]]) {
        const p = corner * 3,
          u = corner * 2;
        const key = [v, normals[p], normals[p + 1], normals[p + 2], uvs[u], uvs[u + 1]].join("/");
        let index = seen.get(key);
        if (index === undefined) {
          sourceVertices?.push(v);
          index = seen.size;
          seen.set(key, index);
          positions.copyWithin(index * 3, p, p + 3);
          normals.copyWithin(index * 3, p, p + 3);
          uvs.copyWithin(index * 2, u, u + 2);
        }
        indices.push(index);
        corner++;
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setIndex(indices);
  geo.setAttribute("position", new THREE.BufferAttribute(positions.slice(0, seen.size * 3), 3));
  geo.setAttribute("normal", new THREE.BufferAttribute(normals.slice(0, seen.size * 3), 3));
  geo.setAttribute("uv", new THREE.BufferAttribute(uvs.slice(0, seen.size * 2), 2));
  return geo;
}

export function embedImage(tex?: THREE.Texture | null) {
  if (!tex) return null;
  const image = tex.image as HTMLImageElement;
  if (!image?.width || !image.height) throw Error("Texture image is unavailable.");
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw Error("Unable to read the texture.");
  if (!tex.flipY) {
    ctx.translate(0, canvas.height);
    ctx.scale(1, -1);
  }
  ctx.drawImage(image, 0, 0);
  const url = canvas.toDataURL();
  if (url === "data:,") throw Error("Texture exceeds browser limits.");
  return url;
}
