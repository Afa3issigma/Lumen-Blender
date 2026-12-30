import {prepareFolders} from "./sceneTree";
import {readSample,cubicTrack,rotationValue} from "./tracks";
import {setGroups,slotIds} from "./finishes";
import {exportChannel} from "./anim";
import { readBinding, validateBinding, exportDocument, skinnedNode } from "./skin";
import { ancestors } from "./hierarchy";
import * as THREE from "three";
import { GLTFExporter } from "three/examples/jsm/exporters/GLTFExporter.js";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { PLYExporter } from "three/examples/jsm/exporters/PLYExporter.js";
import { STLExporter } from "three/examples/jsm/exporters/STLExporter.js";
import { FBXLoader } from "three/examples/jsm/loaders/FBXLoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

import { PLYLoader } from "three/examples/jsm/loaders/PLYLoader.js";
import { STLLoader } from "three/examples/jsm/loaders/STLLoader.js";
import { evaluateMesh } from "./evaluate";
import { embedImage, geometryToPoly, indexedGeometry } from "./interchange";
import { validateMesh } from "./mesh";
import { bakeMaterial,makeMaterial } from "./materials";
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
  if (record.version !== undefined && record.version !== 1)
    throw Error("Unsupported Lumen project version. Open it with a compatible release.");
  const doc = record.doc;
  if (!doc.objects || !doc.geometries || !doc.materials) {
    throw new Error("The project file is missing objects, shapes, or materials.");
  }
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  if (byId.size !== doc.objects.length) throw Error("Duplicate object identifiers.");
  for (const obj of doc.objects) {
    ancestors(obj, byId);
    if (obj.jointBinding) validateBinding(obj.jointBinding, doc.geometries[obj.geometryId!].mesh.pos.length / 3, byId);
  }
  for (const geo of Object.values(doc.geometries)) {
    const err = validateMesh(geo.mesh);
    if (err) throw new Error(err);
  }
  prepareFolders(doc);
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

export const textureFields=["mapUrl","normalUrl","roughnessUrl","metalnessUrl","emissionUrl"] as const;

export async function embeddedImage(file:Blob){
  if(!file.type.startsWith("image/"))throw Error("Choose an image file.");
  const url=await new Promise<string>((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(String(reader.result));
    reader.onerror=()=>reject(Error("Cannot read image."));
    reader.readAsDataURL(file);
  });
  const img=new Image();
  img.src=url;
  await img.decode();
  return url;
}

export async function packProject(doc:Doc){
  const portable={...doc,materials:doc.materials.map(m=>({...m}))};
  for(const m of portable.materials)for(const k of textureFields){
    const url=m[k];
    if(!url)continue;
    try{
      if(url.startsWith("blob:"))m[k]=await embeddedImage(await (await fetch(url)).blob());
      else if(url.startsWith("data:image/")){
        const img=new Image();img.src=url;await img.decode();
      }else throw Error();
    }catch{throw Error(m.name+" has a missing "+k+". Use Inspect scene to relink it.");}
  }
  saveProject(portable);
}

export function saveProject(doc: Doc) {
  const blob = new Blob([serializeDoc(doc)], { type: "application/json" });
  download("lumen-project.lumen", blob);
}

export function materialFor(doc: Doc, obj: Pick<SceneObject,"materialId">): THREE.MeshStandardMaterial {
  const src = doc.materials.find((m) => m.id === obj.materialId) ?? doc.materials[0];
  const baked=src?.useNodes?bakeMaterial(src):src;
  return new THREE.MeshPhysicalMaterial({
    clearcoatRoughness:src?.clearcoatRoughness??0,thickness:src?.thickness??(src?.transmission?.5:0),clearcoat:src?.clearcoat??0,iridescence:src?.iridescence??0,ior:src?.ior??1.45,transmission:src?.transmission??0,
    name: src?.name ?? "Material",
    opacity: src?.opacity ?? 1,
    transparent: (src?.opacity ?? 1) < 1,
    emissive: baked?.emission ?? "#000000",
    emissiveIntensity: baked?.emissionIntensity ?? 0,
    color: baked?.color ?? "#cccccc",
    roughness: baked?.roughness ?? 0.6,
    metalness: baked?.metalness ?? 0,
  });
}

const sources = new WeakMap<THREE.Object3D, SceneObject>();

export function buildExportRoot(doc: Doc, selected?: string[], preserveSkin = false): THREE.Scene {
  if (preserveSkin) doc = exportDocument(doc, selected);
  const root = new THREE.Scene();
  root.name = "Lumen";
  const cache = new Map<string, THREE.MeshStandardMaterial>();
  const nodes = new Map<string, THREE.Object3D>();
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const filter = selected && new Set(selected);
  for (const obj of doc.objects) {
    if (!obj.visible || obj.kind !== "mesh" || (filter && !filter.has(obj.id))) continue;
    const parents = ancestors(obj, byId);
    if (parents.some((p) => !p.visible)) continue;
    for (const p of parents) if (!nodes.has(p.id)) nodes.set(p.id, new THREE.Group());
    if (![...obj.position, ...obj.rotation, ...obj.scale].every(Number.isFinite))
      throw Error(obj.name + " has an invalid transform.");
    const binding = preserveSkin ? obj.jointBinding : undefined;
    if (
      binding &&
      obj.modifiers.some((m) => m.enabled && !["shrinkwrap","smooth", "displace", "deform", "triangulate"].includes(m.type))
    )
      throw Error("Disable topology-changing modifiers before exporting a skin.");
    const mesh = evaluateMesh(obj, doc, { applySkin: !binding });
    if (binding) validateBinding(binding, mesh.pos.length / 3, byId);
    if (obj.geometryId && doc.geometries[obj.geometryId]?.mesh.uvs && !mesh.uvs) {
      throw Error(
        obj.name + " lost its UVs during modifier evaluation. Disable the modifier or apply it and unwrap again.",
      );
    }
    const vertices: number[] = [];
    const geo = indexedGeometry(mesh, obj.smooth, binding ? vertices : undefined);
    const list=setGroups(geo,mesh,obj).map(id=>{
      const mat=cache.get(id)??materialFor(doc,{...obj,materialId:id})
      cache.set(id,mat)
      return mat
    })
    const material=list.length===1?list[0]:list;
    const threeMesh = binding
      ? skinnedNode(geo, material, binding, vertices, byId, nodes)
      : new THREE.Mesh(geo, material);
    nodes.set(obj.id, threeMesh);
  }
  for (const [id, threeMesh] of nodes) {
    const obj = byId.get(id)!;
    threeMesh.userData = { ...obj.metadata, name: obj.name };
    sources.set(threeMesh, obj);
    threeMesh.name = obj.name;
    threeMesh.position.set(...obj.position);
    threeMesh.rotation.set(...obj.rotation);
    threeMesh.scale.set(...obj.scale);
    threeMesh.updateMatrix();
    ((obj.parentId && nodes.get(obj.parentId)) || root).add(threeMesh);
  }
  if (!root.children.length) throw Error("No visible meshes to export.");
  root.updateMatrixWorld(true);
  return root;
}

export async function attachMaps(material:THREE.MeshStandardMaterial,src:Doc["materials"][number]|undefined,loader:THREE.TextureLoader){
        const maps={map:(src?.useNodes?bakeMaterial(src).mapCanvas?.toDataURL():null)??src?.mapUrl,normalMap:src?.normalUrl,roughnessMap:src?.roughnessUrl,metalnessMap:src?.metalnessUrl,emissiveMap:src?.emissionUrl};
        for(const field of Object.keys(maps) as (keyof typeof maps)[]){
          const url=maps[field];
          if (!url) continue;
          if (!url.startsWith("data:image/") && !url.startsWith("blob:"))
            throw Error("Reattach external textures before exporting.");
          const tex = await loader.loadAsync(url);
          tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
          if (field === "map"||field==="emissiveMap") tex.colorSpace = THREE.SRGBColorSpace;
          material[field] = tex;
        }
}
export async function exportUSDZ(doc:Doc,selected?:string[]){
 const {USDZExporter}=await import("three/examples/jsm/exporters/USDZExporter.js")
 const root=buildExportRoot(doc,selected)
 try{
 const materials=new Map<THREE.MeshStandardMaterial,SceneObject>()
 root.traverse(x=>{if(x instanceof THREE.Mesh){if(Array.isArray(x.material))throw Error("Use GLB for per-face materials. USDZ requires one finish per mesh.");materials.set(x.material,sources.get(x)!)}})
 const loader=new THREE.TextureLoader()
 for(const [mat,o] of materials)await attachMaps(mat,doc.materials.find(m=>m.id===o.materialId)??doc.materials[0],loader)
 const bytes=await new USDZExporter().parseAsync(root)
 download("lumen.usdz",new Blob([bytes],{type:"model/vnd.usdz+zip"}))
 }finally{disposeRoot(root)}
}
export async function export3MF(doc:Doc,selected?:string[]){
 const {printArchive}=await import("./formats")
 download("lumen.3mf",new Blob([printArchive(doc,selected) as BlobPart],{type:"model/3mf"}))
}
export async function exportGLTF(doc: Doc, binary: boolean, selected?: string[], onlyClip?: string) {
  const filename=onlyClip?.replace(/[^a-zA-Z0-9 _.-]/g,"_") || "model";
  download(filename+(binary?".glb":".gltf"), await encodeGLTF(doc,binary,selected,onlyClip));
}

export async function encodeGLTF(doc: Doc, binary: boolean, selected?: string[], onlyClip?: string, loader = new THREE.TextureLoader()) {
  const root = buildExportRoot(doc, selected, true);
  try {

    const seen = new Set<THREE.Material>();
    const clips = new Map<string, THREE.KeyframeTrack[]>();
    const children: THREE.Object3D[] = [];
    root.traverse((node) => {
      if (node !== root) children.push(node);
    });
    for (const child of children) {
      const value = (child as THREE.Mesh).material as THREE.MeshStandardMaterial|THREE.MeshStandardMaterial[];
      const obj = sources.get(child)!;
      const ids=slotIds(obj)
      for(const [i,material] of (Array.isArray(value)?value:[value]).entries()){
      const src = doc.materials.find((m) => m.id === ids[i]) ?? doc.materials[0];
      if (material && !seen.has(material)) {
        seen.add(material);
        await attachMaps(material,src,loader);
        // GLTFExporter writes KHR_materials_emissive_strength whenever
        // intensity differs from 1. Preserve dark materials as black.
        if (material.emissiveIntensity === 0 || material.emissive.equals(new THREE.Color(0))) {
          material.emissive.set(0);
          material.emissiveIntensity = 1;
        }
      }
      }
      for (const clip of [{ name: obj.clipName ?? "Timeline", keys: obj.keyframes }, ...(obj.otherClips ?? [])]) {
        if(onlyClip && clip.name!==onlyClip)continue;
        const tracks = clips.get(clip.name) ?? [];
        clips.set(clip.name, tracks);
        for (const channel of ["position", "rotation", "scale"] as const) {
          let keys = clip.keys.filter((k) => !k.boneId && k[channel]).sort((a, b) => a.frame - b.frame);
          if (!keys.length) continue;
          if (
            !(doc.settings.fps > 0 && Number.isFinite(doc.settings.fps)) ||
            keys.some(
              (k, i) =>
                !Number.isFinite(k.frame) ||
                !k[channel]!.every(Number.isFinite) ||
                (i && k.frame === keys[i - 1].frame),
            )
          ) {
            throw Error(obj.name + " has invalid keyframes or frame rate.");
          }
          if(keys.every(k=>!k.ease&&k.source?.[channel]?.mode==="cubic")){
            tracks.push(cubicTrack(keys,channel,child.uuid+"."+(channel==="rotation"?"quaternion":channel),doc.settings.fps));
            continue;
          }
          const track=exportChannel(keys,channel,doc.settings.interp);
          keys=track.keys;
          const times = keys.map((k) => (k.frame - 1) / doc.settings.fps);
          if(times.some((t,i)=>i>0 && Math.fround(t)<=Math.fround(times[i-1]))) throw Error(obj.name+" has keys too close together for glTF. Separate them in the timeline.");
          const mode = track.step ? THREE.InterpolateDiscrete : THREE.InterpolateLinear;
          tracks.push(
            channel === "rotation"
              ? new THREE.QuaternionKeyframeTrack(
                  child.uuid + ".quaternion",
                  times,
                  keys.flatMap((k) => rotationValue(k).toArray()),
                  mode,
                )
              : new THREE.VectorKeyframeTrack(
                  child.uuid + "." + channel,
                  times,
                  keys.flatMap((k) => k[channel]!),
                  mode,
                ),
          );
        }
      }
    }
    if(onlyClip && !clips.get(onlyClip)?.length) throw Error("No exportable transform or joint tracks in "+onlyClip+".");

    const animations = [...clips]
      .filter(([, tracks]) => tracks.length)
      .map(([name, tracks]) => new THREE.AnimationClip(name, -1, tracks));
    const exporter = new GLTFExporter();
    const data = await new Promise<ArrayBuffer | object>((resolve, reject) => {
      exporter.parse(root, resolve, reject, { binary, trs: true, animations });
    });
    if (binary && data instanceof ArrayBuffer) {
      return new Blob([data], { type: "model/gltf-binary" });
    } else {
      return new Blob([JSON.stringify(data)], { type: "model/gltf+json" });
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
    if (child instanceof THREE.SkinnedMesh) child.skeleton.dispose();
    for (const mat of (Array.isArray(mesh.material)?mesh.material:[mesh.material])) {
      (mat as THREE.MeshStandardMaterial)?.map?.dispose();
      for(const k of ["normalMap","metalnessMap","roughnessMap","emissiveMap"] as const)(mat as THREE.MeshStandardMaterial)?.[k]?.dispose();
      mat?.dispose?.();
    }
  });
}

export function objectsFromGroup(
  group: THREE.Object3D,
  fps = 24,
  animations: {
    name?: string;
    tracks?: { name: string; times: ArrayLike<number>; values: ArrayLike<number>;getInterpolation?:()=>number|undefined }[];
  }[] = [],
  includeSkins = true,
): { objects: SceneObject[]; geometries: Doc["geometries"]; materials: Doc["materials"] } {
  const geometries: Doc["geometries"] = {};
  const materials: Doc["materials"] = [];
  const objects: SceneObject[] = [];
  const matCache = new Map<string, string>();
  const ids = new Map<THREE.Object3D, string>();
  const required = new Set<THREE.Object3D>();
  group.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    if (includeSkins && child instanceof THREE.SkinnedMesh) {
      for (const bone of child.skeleton.bones) {
        for (let p: THREE.Object3D | null = bone; p && p !== group; p = p.parent) required.add(p);
      }
    }
    for (let p = child.parent; p && p !== group; p = p.parent) required.add(p);
  });
  const names = new Set<string>();
  const clipNames = animations.map((clip, i) => {
    const base = clip.name || "Clip " + (i + 1);
    let name = base;
    for (let n = 2; names.has(name); n++) name = base + " " + n;
    names.add(name);
    return name;
  });
  group.updateMatrixWorld(true);
  group.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh && !required.has(child)) return;
    const id = uid("obj");
    ids.set(child, id);
    let geoId: string | undefined;
    let matId: string | undefined,faceMaterials:SceneObject["faceMaterials"];
    if (mesh.isMesh) {
      const geo = mesh.geometry as THREE.BufferGeometry;
      const poly = geometryToPoly(geo);
      geoId = uid("geo");
      geometries[geoId] = { mesh: poly, rev: 1 };
      const readMaterial=(srcMat:THREE.Material)=>{
      let matId:string|undefined;
      const color =
        srcMat && "color" in srcMat && srcMat.color ? `#${(srcMat.color as THREE.Color).getHexString()}` : "#d7b59a";
      const key = srcMat?.uuid ?? mesh.uuid;
      matId = matCache.get(key);
      if (!matId) {
        const surface = srcMat as THREE.MeshPhysicalMaterial;
        const mat = makeMaterial(srcMat?.name || "Imported", {
          color,
          mapUrl: embedImage(surface?.map),
          normalUrl: embedImage(surface?.normalMap),
          roughnessUrl:embedImage(surface?.roughnessMap),metalnessUrl:embedImage(surface?.metalnessMap),emissionUrl:embedImage(surface?.emissiveMap),
          transmission:surface?.transmission??0,ior:surface?.ior??1.5,clearcoatRoughness:surface?.clearcoatRoughness??0,thickness:surface?.thickness??0,clearcoat:surface?.clearcoat??0,iridescence:surface?.iridescence??0,
          opacity: surface?.opacity ?? 1,
          emission: surface?.emissive ? "#" + surface.emissive.getHexString() : "#000000",
          emissionIntensity: surface?.emissiveIntensity ?? 0,
          roughness: srcMat && "roughness" in srcMat ? Number(srcMat.roughness) : 0.6,
          metalness: (srcMat && "metalness" in srcMat ? Number(srcMat.metalness) : 0) || 0,
        });
        matId = mat.id;
        matCache.set(key, matId);
        materials.push(mat);
      }
      return matId
      }
      const slots=(Array.isArray(mesh.material)?mesh.material:[mesh.material]).map(readMaterial)
      matId=slots[0]
      if(slots.length>1)for(const group of geo.groups){
        const slot=slots[group.materialIndex??0]
        if(!slot||slot===matId)continue
        faceMaterials??={}
        for(let i=group.start/3;i<Math.min(poly.faces.length,(group.start+group.count)/3);i++)faceMaterials[i]=slot
      }
    }
    const pos = child.position,
      quat = child.quaternion,
      scl = child.scale;
    const euler = new THREE.Euler().setFromQuaternion(quat);
    const obj: SceneObject = {
      id,
      name: typeof mesh.userData.name === "string" ? mesh.userData.name : mesh.name || "Imported",
      metadata: mesh.userData,
      kind: mesh.isMesh ? "mesh" : "empty",
      parentId: child.parent ? (ids.get(child.parent) ?? null) : null,
      position: [pos.x, pos.y, pos.z],
      rotation: [euler.x, euler.y, euler.z],
      scale: [scl.x, scl.y, scl.z],
      visible: true,
      locked: false,
      geometryId: geoId,
      materialId: matId,faceMaterials,
      modifiers: [],
      smooth: true,
      keyframes: [],
      primitive: null,
    };
    if (animations.length) {
      const clips = animations.map((clip, i) => ({
        name: clipNames[i],
        keys: keysFromAnimations(mesh.name || mesh.uuid, [clip], fps),
      }));
      obj.clipName = clips[0].name;
      obj.keyframes = clips[0].keys;
      obj.otherClips = clips.slice(1);
    }
    objects.push(obj);
  });
  if (includeSkins) {
    const byId = new Map(objects.map((o) => [o.id, o]));
    for (const [node, id] of ids) {
      if (!(node instanceof THREE.SkinnedMesh)) continue;
      const obj = byId.get(id)!;
      obj.jointBinding = readBinding(node, ids);
      validateBinding(obj.jointBinding, geometries[obj.geometryId!].mesh.pos.length / 3, byId);
    }
  }
  if (objects.length === 0) throw new Error("No mesh data was found in that file.");
  return { objects, geometries, materials };
}

function keysFromAnimations(
  name: string,
  animations: { tracks?: { name: string; times: ArrayLike<number>; values: ArrayLike<number>;getInterpolation?:()=>number|undefined }[] }[],
  fps: number,
): Keyframe[] {
  const keys = new Map<number, Keyframe>();
  for (const clip of animations) {
    for (const track of clip.tracks ?? []) {
      const node = track.name.slice(0, track.name.lastIndexOf("."));
      if (node !== name) continue;
      const channel = track.name.endsWith(".position")
        ? "position"
        : track.name.endsWith(".quaternion")
          ? "rotation"
          : track.name.endsWith(".scale")
            ? "scale"
            : null;
      if (!channel) continue;
      const width = channel === "rotation" ? 4 : 3;
      const stride = track.values.length / track.times.length;
      if (stride !== width && stride !== width * 3) continue;
      for (let i = 0; i < track.times.length; i++) {
        const frame = 1 + track.times[i] * fps;
        const prev = keys.get(frame) ?? { frame };
        const o = i * stride + (stride === width ? 0 : width);
        readSample(prev,channel,track,o,stride===width*3,fps);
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

export async function importFile(
  file: File,
  fps = 24,
  files:File[]=[file],
): Promise<{ objects: SceneObject[]; geometries: Doc["geometries"]; materials: Doc["materials"]; note: string }> {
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
      const manager=new THREE.LoadingManager()
      const refs=new Map(files.map(f=>[f.name.toLowerCase(),URL.createObjectURL(f)]))
      manager.setURLModifier(uri=>{
        if(/^(data:|blob:)/.test(uri))return uri
        const key=decodeURIComponent(uri.split("/").pop()!).toLowerCase()
        const local=refs.get(key)
        if(!local)throw Error("Include the companion file "+key)
        return local
      })
      let gltf
      try{gltf=await new GLTFLoader(manager).parseAsync(await file.arrayBuffer(),"")}
      finally{refs.forEach(uri=>URL.revokeObjectURL(uri))}
      const built = objectsFromGroup(gltf.scene, fps, gltf.animations);
      return {
        ...built,
        note: "Imported glTF. Object hierarchy and transform clips imported. Four-weight skins supported. One UV channel. Multiple glTF primitives open as separate mesh parts.",
      };
    }
    if (/\.(obj|svg|dae|3mf|usd[acz]?)$/.test(name)){
      return await (await import("./formats")).readSceneFile(file,fps,files)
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
        ...objectsFromGroup(group, fps, [], false),
        note: "Imported FBX geometry. Complex materials, skinning, and some animations may be incomplete — FBX support in the browser is limited.",
      };
    }
    throw new Error("Unsupported file type. Use glTF, GLB, OBJ, STL, PLY, FBX, SVG, DAE, 3MF, USD, or a Lumen project JSON.");
  } catch (err) {
    if (err instanceof Error && /unsupported file type/i.test(err.message)) throw err;
    const message = err instanceof Error ? err.message : "Import failed";
    throw new Error(`Could not import "${file.name}". ${message}`);
  } finally {
    URL.revokeObjectURL(url);
  }
}
