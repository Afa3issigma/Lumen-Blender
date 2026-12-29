import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { OBJLoader } from "three/examples/jsm/loaders/OBJLoader.js";
import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { evaluateMesh } from "./evaluate";
import { embedImage, geometryToPoly, indexedGeometry } from "./interchange";
import { validateMesh } from "./mesh";
import { makeMaterial } from "./materials";
import type { Doc, Keyframe, SceneObject } from "./types";
import { uid } from "./types";

const DB_NAME = "lumen-studio";
const STORE = "kv";

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains(STORE)) req.result.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function idbSet(key: string, value: unknown): Promise<void> {
  const db = await openDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, "readwrite");
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
}

export async function idbGet<T>(key: string): Promise<T | undefined> {
  const db = await openDb();
  const value = await new Promise<T | undefined>((resolve, reject) => {
    const tx = db.transaction(STORE, "readonly");
    const req = tx.objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result as T | undefined);
    req.onerror = () => reject(req.error);
  });
  db.close();
  return value;
}

export function serializeDoc(doc: Doc): string {
  return JSON.stringify({ format: "lumen-project", version: 1, doc });
}

export function parseProject(text: string): Doc {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error("This file is not valid JSON, so it could not be opened.");
  }
  const record = data as { format?: string; version?: number; doc?: Doc };
  if (record?.format !== "lumen-project" || !record.doc) {
    throw new Error("This is not a Lumen project file. .blend files are not supported.");
  }
  if (record.version !== undefined && record.version !== 1) throw Error("Unsupported Lumen project version. Open it with a compatible release.");
  const doc = record.doc;
  if (!doc.objects || !doc.geometries || !doc.materials) {
    throw new Error("The project file is missing objects, shapes, or materials.");
  }
  for (const geo of Object.values(doc.geometries)) {
    const err = validateMesh(geo.mesh);
    if (err) throw new Error(err);
  }
  return doc;
}

function download(filename: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function saveProject(doc: Doc) {
  const blob = new Blob([serializeDoc(doc)], { type: "application/json" });
  download("lumen-project.lumen", blob);
}

function materialFor(doc: Doc, obj: SceneObject): THREE.MeshStandardMaterial {
  const src = doc.materials.find((m) => m.id === obj.materialId) ?? doc.materials[0];
  return new THREE.MeshStandardMaterial({
    name: src?.name ?? "Material",
    opacity: src?.opacity ?? 1,
    transparent: (src?.opacity ?? 1) < 1,
    emissive: src?.emission ?? "#000000",
    emissiveIntensity: src?.emissionIntensity ?? 0,
    color: src?.color ?? "#cccccc",
    roughness: src?.roughness ?? 0.6,
    metalness: src?.metalness ?? 0,
  });
}

const sources = new WeakMap<THREE.Object3D, SceneObject>();

export function buildExportRoot(doc: Doc, selected?: string[]): THREE.Group {
  const root = new THREE.Group();
  root.name = "Lumen";
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  const filter = selected && new Set(selected);
  for (const obj of doc.objects) {
    if (!obj.visible || obj.kind !== "mesh" || (filter && !filter.has(obj.id))) continue;
    if (![...obj.position, ...obj.rotation, ...obj.scale].every(Number.isFinite)) throw Error(obj.name + " has an invalid transform.");
    const mesh = evaluateMesh(obj, doc);
    if (obj.geometryId && doc.geometries[obj.geometryId]?.mesh.uvs && !mesh.uvs) {
      throw Error(obj.name + " lost its UVs during modifier evaluation. Disable the modifier or apply it and unwrap again.");
    }
    const geo = indexedGeometry(mesh, obj.smooth);
    const id = obj.materialId ?? doc.materials[0]?.id ?? "";
    const material = cache.get(id) ?? materialFor(doc, obj);
    cache.set(id, material);
    const threeMesh = new THREE.Mesh(geo, material);
    threeMesh.userData = { ...obj.metadata, name: obj.name };
    sources.set(threeMesh, obj);
    threeMesh.name = obj.name;
    threeMesh.position.set(...obj.position);
    threeMesh.rotation.set(...obj.rotation);
    threeMesh.scale.set(...obj.scale);
    threeMesh.updateMatrix();
    root.add(threeMesh);
  }
  if (!root.children.length) throw Error("No visible meshes to export.");
  root.updateMatrixWorld(true);
  return root;
}

export async function exportGLTF(doc: Doc, binary: boolean, selected?: string[]) {
  const root = buildExportRoot(doc, selected);
  try {
    const loader = new THREE.TextureLoader();
    const seen = new Set<THREE.Material>();
    const tracks: THREE.KeyframeTrack[] = [];
    for (const child of root.children) {
      const material = (child as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const obj = sources.get(child)!;
      const src = doc.materials.find(m => m.id === obj.materialId) ?? doc.materials[0];
      if (!seen.has(material)) {
        seen.add(material);
        for (const field of ["map", "normalMap"] as const) {
          const url = field === "map" ? src?.mapUrl : src?.normalUrl;
          if (!url) continue;
          if (!url.startsWith("data:image/") && !url.startsWith("blob:")) throw Error("Reattach external textures before exporting.");
          const tex = await loader.loadAsync(url);
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          if (field === "map") tex.colorSpace = THREE.SRGBColorSpace;
          material[field] = tex;
        }
      }
      for (const channel of ["position", "rotation", "scale"] as const) {
        const keys = obj.keyframes.filter(k => !k.boneId && k[channel]).sort((a,b) => a.frame - b.frame);
        if (!keys.length) continue;
        if (!(doc.settings.fps > 0 && Number.isFinite(doc.settings.fps)) ||
          keys.some((k,i) => !Number.isFinite(k.frame) || !k[channel]!.every(Number.isFinite) || (i && k.frame === keys[i-1].frame))) {
          throw Error(obj.name + " has invalid keyframes or frame rate.");
        }
        const times = keys.map(k => (k.frame - 1) / doc.settings.fps);
        const mode = doc.settings.interp === "constant" ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
        tracks.push(channel === "rotation"
          ? new THREE.QuaternionKeyframeTrack(child.uuid + ".quaternion", times, keys.flatMap(k => new THREE.Quaternion().setFromEuler(new THREE.Euler(...k.rotation!)).toArray()), mode)
          : new THREE.VectorKeyframeTrack(child.uuid + "." + channel, times, keys.flatMap(k => k[channel]!), mode));
      }
    }
    const animations = tracks.length ? [new THREE.AnimationClip("Timeline", -1, tracks)] : [];
    const exporter = new GLTFExporter();
    const data = await new Promise<ArrayBuffer | object>((resolve, reject) => {
      exporter.parse(root, resolve, reject, { binary, trs: true, animations });
    });
    if (binary && data instanceof ArrayBuffer) {
      download("model.glb", new Blob([data], { type: "model/gltf-binary" }));
    } else {
      download("model.gltf", new Blob([JSON.stringify(data)], { type: "model/gltf+json" }));
    }
  } finally {
    disposeRoot(root);
  }
}

export function exportOBJ(doc: Doc, selected?: string[]) {
  const root = buildExportRoot(doc, selected);
  const text = new OBJExporter().parse(root);
  download("model.obj", new Blob([text], { type: "text/plain" }));
  disposeRoot(root);
}

export function exportSTL(doc: Doc, selected?: string[]) {
  const root = buildExportRoot(doc, selected);
  const data = new STLExporter().parse(root, { binary: true });
  download("model.stl", new Blob([data], { type: "model/stl" }));
  disposeRoot(root);
}

export function exportPLY(doc: Doc, selected?: string[]) {
  const root = buildExportRoot(doc, selected);
  const data = new PLYExporter().parse(root, () => undefined, { binary: true });
  if (!data) throw new Error("PLY export produced no data.");
  download("model.ply", new Blob([data], { type: "application/octet-stream" }));
  disposeRoot(root);
}

function disposeRoot(root: THREE.Object3D) {
  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    mesh.geometry?.dispose?.();
    const mat = mesh.material;
    if (Array.isArray(mat)) mat.forEach((m) => m.dispose());
    else {
      (mat as THREE.MeshStandardMaterial)?.map?.dispose();
      (mat as THREE.MeshStandardMaterial)?.normalMap?.dispose();
      mat?.dispose?.();
    }
  });
}

export function objectsFromGroup(group: THREE.Object3D, fps = 24, animations: { name?: string; tracks?: { name: string; times: ArrayLike<number>; values: ArrayLike<number> }[] }[] = []): { objects: SceneObject[]; geometries: Doc["geometries"]; materials: Doc["materials"] } {
  const geometries: Doc["geometries"] = {};
  const materials: Doc["materials"] = [];
  const objects: SceneObject[] = [];
  const matCache = new Map<string, string>();
  group.updateMatrixWorld(true);
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    const geo = mesh.geometry as THREE.BufferGeometry;
    const poly = geometryToPoly(geo);
    const geoId = uid("geo");
    geometries[geoId] = { mesh: poly, rev: 1 };
    const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    const color = (srcMat && "color" in srcMat && srcMat.color) ? `#${(srcMat.color as THREE.Color).getHexString()}` : "#d7b59a";
    const key = srcMat?.uuid ?? mesh.uuid;
    let matId = matCache.get(key);
    if (!matId) {
      const surface = srcMat as THREE.MeshStandardMaterial;
      const mat = makeMaterial(srcMat?.name || "Imported", {
        color,
        mapUrl: embedImage(surface?.map),
        normalUrl: embedImage(surface?.normalMap),
        opacity: surface?.opacity ?? 1,
        emission: surface?.emissive ? "#" + surface.emissive.getHexString() : "#000000",
        emissionIntensity: surface?.emissiveIntensity ?? 0,
        roughness: (srcMat && "roughness" in srcMat ? Number(srcMat.roughness) : 0.6),
        metalness: (srcMat && "metalness" in srcMat ? Number(srcMat.metalness) : 0) || 0,
      });
      matId = mat.id;
      matCache.set(key, matId);
      materials.push(mat);
    }
    const pos = mesh.getWorldPosition(new THREE.Vector3());
    const quat = mesh.getWorldQuaternion(new THREE.Quaternion());
    const scl = mesh.getWorldScale(new THREE.Vector3());
    const euler = new THREE.Euler().setFromQuaternion(quat);
    const obj: SceneObject = {
      id: uid("obj"),
      name: typeof mesh.userData.name === "string" ? mesh.userData.name : mesh.name || "Imported",
      metadata: mesh.userData,
      kind: "mesh",
      parentId: null,
      position: [pos.x, pos.y, pos.z],
      rotation: [euler.x, euler.y, euler.z],
      scale: [scl.x, scl.y, scl.z],
      visible: true,
      locked: false,
      geometryId: geoId,
      materialId: matId,
      modifiers: [],
      smooth: true,
      keyframes: [],
      primitive: null,
    };
    const keys = keysFromAnimations(mesh.name || mesh.uuid, animations.slice(0, 1), fps);
    if (keys.length) obj.keyframes = keys;
    objects.push(obj);
  });
  if (objects.length === 0) throw new Error("No mesh data was found in that file.");
  return { objects, geometries, materials };
}

function keysFromAnimations(name: string, animations: { tracks?: { name: string; times: ArrayLike<number>; values: ArrayLike<number> }[] }[], fps: number): Keyframe[] {
  const keys = new Map<number, Keyframe>();
  for (const clip of animations) {
    for (const track of clip.tracks ?? []) {
      const node = track.name.slice(0, track.name.lastIndexOf("."));
      if (node !== name) continue;
      const channel = track.name.includes("position") ? "position" : track.name.includes("quaternion") ? "rotation" : track.name.includes("scale") ? "scale" : null;
      if (!channel) continue;
      const width = channel === "rotation" ? 4 : 3;
      const stride = track.values.length / track.times.length;
      if (stride !== width && stride !== width * 3) continue;
      for (let i = 0; i < track.times.length; i++) {
        const frame = Math.max(1, 1 + Math.round(track.times[i] * fps));
        const prev = keys.get(frame) ?? { frame };
        const o = i * stride + (stride === width ? 0 : width);
        if (channel === "rotation") {
          const q = new THREE.Quaternion().fromArray(track.values, o).normalize();
          const e = new THREE.Euler().setFromQuaternion(q);
          prev.rotation = [e.x, e.y, e.z];
        }
        const vec: [number, number, number] = [track.values[o] ?? 0, track.values[o + 1] ?? 0, track.values[o + 2] ?? 0];
        if (channel === "position") prev.position = vec;
        if (channel === "scale") prev.scale = vec;
        keys.set(frame, prev);
      }
    }
  }
  return [...keys.values()].sort((a, b) => a.frame - b.frame);
}

async function fileToUrl(file: File): Promise<string> {
  const buf = await file.arrayBuffer();
  const blob = new Blob([buf]);
  return URL.createObjectURL(blob);
}

export async function importFile(file: File, fps = 24): Promise<{ objects: SceneObject[]; geometries: Doc["geometries"]; materials: Doc["materials"]; note: string }> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".json")) {
    const text = await file.text();
    if (text.includes("lumen-project")) {
      throw new Error("Use Open project for .json Lumen files.");
    }
  }
  const url = await fileToUrl(file);
  try {
    if (name.endsWith(".glb") || name.endsWith(".gltf")) {
      const gltf = await new GLTFLoader().loadAsync(url);
      const built = objectsFromGroup(gltf.scene, fps, gltf.animations as unknown as { tracks?: { name: string; times: ArrayLike<number>; values: ArrayLike<number> }[] }[]);
      return { ...built, note: "Imported glTF. Flattened meshes. Only the first material per mesh, base and normal maps, and first clip mesh transforms are supported. Skins and parent animation omitted." };
    }
    if (name.endsWith(".obj")) {
      const group = await new OBJLoader().loadAsync(url);
      return { ...objectsFromGroup(group), note: "Imported OBJ geometry." };
    }
    if (name.endsWith(".stl")) {
      const geo = await new STLLoader().loadAsync(url);
      return { ...objectsFromGroup(new THREE.Mesh(geo)), note: "Imported STL triangles." };
    }
    if (name.endsWith(".ply")) {
      const geo = await new PLYLoader().loadAsync(url);
      return { ...objectsFromGroup(new THREE.Mesh(geo)), note: "Imported PLY geometry." };
    }
    if (name.endsWith(".fbx")) {
      const group = await new FBXLoader().loadAsync(url);
      return {
        ...objectsFromGroup(group),
        note: "Imported FBX geometry. Complex materials, skinning, and some animations may be incomplete — FBX support in the browser is limited.",
      };
    }
    throw new Error("Unsupported file type. Use glTF, GLB, OBJ, STL, PLY, FBX, or a Lumen project JSON.");
  } catch (err) {
    if (err instanceof Error && /unsupported file type/i.test(err.message)) throw err;
    const message = err instanceof Error ? err.message : "Import failed";
    throw new Error(`Could not import "${file.name}". ${message}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
