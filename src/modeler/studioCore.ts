import type {Level} from "./simplify";
import { uid, type Doc, type SceneObject, type GeoAsset, type MaterialAsset } from "./types";
import { sampleObject } from "./anim";
import { evaluateMesh } from "./evaluate";
import { cloneMesh, type PolyMesh } from "./mesh";

export const defaults = {
  width: 1280,
  height: 720,
  camera: "",
  turntable: false,
  sweep: false,
  sweepColor: "#b0b5bf",
  orthographic: false,
  span: 6,
  transparent: false,
  background: "#242933",
  environment: "",
  preset: "studio",
  quality: "balanced",
  probe: false,
  sky: false,
  power: 1,
  angle: 0,
  exposure: 1,
  tone: "ACES",
  shadows: true,
  bloom: 0.15,
  ao: 0.45,
  reflection: 0,
  volume: 0,
  fog: 0,
  dof: true,
  shutter: 1,
  path: false,
  samples: 32,
  bounces: 4,
};
export type RenderOptions = typeof defaults;
export function frameDoc(doc: Doc, frame: number): Doc {
  return {
    ...doc,
    objects: doc.objects.map((o) => {
      const pose = sampleObject(o, frame, doc.settings.interp);
      return {
        ...o,
        position: pose.position ?? o.position,
        rotation: pose.rotation ?? o.rotation,
        scale: pose.scale ?? o.scale,
        bones: o.bones?.map((b) => ({ ...b, offset:pose.boneOffset?.[b.id]??b.offset, rotation: pose.boneRot[b.id] ?? b.rotation })),
      };
    }),
  };
}
export function renderRange(config: RenderOptions, start: number, end: number) {
  const { width: w, height: h } = config;
  if (![w, h, start, end].every(Number.isInteger) || w < 16 || h < 16 || w > 8192 || h > 8192 || w * h > 16777216)
    throw Error("Choose whole dimensions from 16 to 8192 and up to 16 megapixels.");
  if (start < 1 || end < start || end - start >= 600) throw Error("Choose 1–600 consecutive frames.");
  if (
    ![1, 2, 4, 8].includes(config.shutter) ||
    !Number.isInteger(config.samples) ||
    config.samples < 1 ||
    config.samples > 1024 ||
    !Number.isInteger(config.bounces) ||
    config.bounces < 1 ||
    config.bounces > 12
  )
    throw Error("Check shutter samples, path samples and bounces.");
  if (
    config.span <= 0 ||
    config.exposure <= 0 ||
    config.power < 0 ||
    config.fog < 0 ||
    config.volume < 0 ||
    config.volume > 1 ||
    config.reflection < 0 ||
    config.reflection > 1 ||
    config.ao < 0 ||
    config.ao > 1 ||
    config.bloom < 0
  )
    throw Error("Check the lens and lighting values.");
  if (config.path && start !== end) throw Error("Path tracing is available for stills. Switch to WebGL for animation.");
  return Array.from({ length: end - start + 1 }, (_, i) => start + i);
}
export type Asset = {
  id: string;
  name: string;
  tags: string;
  geometry: GeoAsset;
  material?: MaterialAsset;
  finishes?: MaterialAsset[];
  object: SceneObject;
};
export function captureAsset(doc: Doc, o: SceneObject, name: string, tags: string): Asset {
  if (!o.geometryId || !name.trim()) throw Error("Select a mesh and give the asset a name.");
  if (o.skin || o.jointBinding || o.cache || o.shapes?.length || o.modifiers.some((m) => m.targetId))
    throw Error("Save a project for rigs, cached motion, shape keys or modifiers that refer to other objects.");
  const geometry = doc.geometries[o.geometryId];
  const object = {
    ...o,
    name: name.trim(),
    position: [0, 0, 0] as [number, number, number],
    keyframes: [],
    otherClips: undefined,
    clipName: undefined,
    body: undefined,
    collection: undefined, folderId: undefined,
    parentId: null,
    locked: false,
    visible: true,
  };
  return structuredClone({
    id: uid("asset"),
    name: object.name,
    tags,
    geometry,
    finishes: doc.materials.filter((m) => Object.values(o.faceMaterials ?? {}).includes(m.id)),
    material: doc.materials.find((m) => m.id === o.materialId),
    object,
  });
}
export function insertAsset(doc: Doc, asset: Asset, linked: boolean) {
  const a = structuredClone(asset),
    key = "library_" + a.id;
  const geometryId = linked ? key : uid("geo");
  doc.geometries[geometryId] ??= a.geometry;
  let materialId = doc.materials[0]?.id;
  if (a.material) {
    materialId = linked ? key : uid("mat");
    if (!doc.materials.some((m) => m.id === materialId)) doc.materials.push({ ...a.material, id: materialId });
  }
  if (a.object.faceMaterials) {
    const mapping = new Map<string, string>();
    for (const mat of a.finishes ?? []) {
      const slot = linked ? key + "_" + mat.id : uid("mat");
      if (!doc.materials.some((m) => m.id === slot)) doc.materials.push({ ...mat, id: slot });
      mapping.set(mat.id, slot);
    }
    a.object.faceMaterials = Object.fromEntries(
      Object.entries(a.object.faceMaterials).map(([face, old]) => [face, mapping.get(old)!]),
    );
  }
  const id = uid("obj");
  doc.objects.push({
    ...a.object,
    id,
    geometryId,
    materialId,
    position: [...doc.cursor],
    modifiers: a.object.modifiers.map((m) => ({ ...m, id: uid("mod") })),
  });
  return id;
}
export function duplicateMaterials(doc: Doc) {
  const seen = new Map<string, string>(),
    redirect = new Map<string, string>();
  for (const m of doc.materials) {
    const { id, name, nodes, links, ...props } = m;
    const ref = (key: string) => nodes.findIndex((n) => n.id === key);
    const key = JSON.stringify([
      Object.entries(props).sort(([a], [b]) => a.localeCompare(b)),
      nodes.map(({ id, ...rest }) => rest),
      links.map((l) => ({ input: l.input, from: ref(l.from), to: ref(l.to) })),
    ]);
    if (seen.has(key) && !id.startsWith("library_")) redirect.set(id, seen.get(key)!);
    else seen.set(key, id);
  }
  return redirect;
}
export function mergeMaterials(doc: Doc) {
  const remap = duplicateMaterials(doc);
  for (const o of doc.objects) if (o.materialId && remap.has(o.materialId)) o.materialId = remap.get(o.materialId);
  for (const o of doc.objects)
    if (o.faceMaterials)
      for (const [face, id] of Object.entries(o.faceMaterials)) o.faceMaterials[Number(face)] = remap.get(id) ?? id;
  doc.materials = doc.materials.filter((m) => !remap.has(m.id));
}
export function lodSource(doc: Doc, o: SceneObject) {
  if(o.locked || o.metadata?.lumenLODSource)throw Error("Choose the unlocked original mesh.");
  if(o.body || o.armatureId || o.modifiers.some(m=>m.enabled && m.targetId))throw Error("Detach physics, rig or live targets first.");
  if(o.geometryId && doc.geometries[o.geometryId]?.mesh.mask?.some(Boolean))throw Error("Clear sculpt masks before reduction.");
  if (!o.geometryId || o.skin || o.jointBinding || o.cache || o.shapes?.length)
    throw Error("Select an unrigged mesh without shape keys or simulation caches.");
  const mesh=evaluateMesh(o,doc);
  const base=doc.geometries[o.geometryId].mesh;
  if(base.uvs&&!mesh.uvs)throw Error("A modifier removes UVs. Apply and unwrap first.");
  if(o.faceMaterials && mesh.faces.length!==base.faces.length)throw Error("Topology changes would invalidate face finishes.");
  return mesh;
}
export function installLevels(doc: Doc, source: SceneObject, levels: Level[]) {
  if (!levels.length) throw Error("No safe reduction found. Try a denser mesh or unwrap fewer seams.");
  const offset=doc.objects.filter(x=>x.metadata?.lumenLODSource===source.id).reduce((n,x)=>Math.max(n,Number(x.metadata?.lumenLevel)||0),0);
  levels.forEach((mesh, i) => {
    const geometryId = uid("geo");
    doc.geometries[geometryId] = { mesh: cloneMesh(mesh), rev: 1 };
    doc.objects.push({
      ...structuredClone(source),
      id: uid("obj"),
      name: source.name + " · LOD " + (offset+i+1),
      faceMaterials:mesh.slots,
      metadata:{...source.metadata,lumenLODSource:source.id,lumenLevel:offset+i+1,lumenBefore:mesh.before,lumenTarget:mesh.target},
      geometryId,
      modifiers: [],
      primitive: null,
      visible: false,
      body: undefined,
    });
  });
}

export function useLOD(doc:Doc,source:SceneObject,index:number){
 const group=doc.objects.filter(o=>o.id===source.id||o.metadata?.lumenLODSource===source.id);
 const chosen=index===0?source:group.find(o=>o.metadata?.lumenLevel===index);
 if(!chosen||!Number.isInteger(index)||group.some(o=>o.locked))throw Error("Choose an available level and unlock the group.");
 if(index && doc.objects.some(o=>o.parentId===source.id))throw Error("Moving visibility would hide child objects. Export the selected copy separately.");
 for(const item of group)item.visible=item.id===chosen.id;
}
