import {mergeMeshes} from "./merge";
import {assignWeight} from "./skin";
import {objectMatrixElements} from "./evaluate";
import {ancestors} from "./hierarchy";
import { create } from "zustand";
import * as THREE from "three";
import { limitRotation, upsertKey } from "./anim";
import {rigCommands} from "./rigCommands";
import { evaluateMesh } from "./evaluate";
import {
  edgeList,
  bevelAll,
  catmullClark,
  cloneMesh,
  coplanarToQuads,
  cutPlane,
  deleteFaces,
  deleteVerts,
  dissolveEdges,
  extrudeFaces,
  flipFaces,
  insetFaces,
  laplacianSmooth,
  loopCut,
  mergeVerts,
  moveVerts,
  proportionalWeights,
  recalcOutward,
  ripFaces,
  separateFaces,
  symmetryPartners,
  validateMesh,
  weld,
  type PolyMesh,
  type Vec3,
} from "./mesh";
import { makeMaterial, MATERIAL_PRESETS } from "./materials";
import { defaultSpec, meshFromSpec } from "./primitives";
import {
  uid,
  type Bone,
  type Brush,
  type Doc,
  type Elem,
  type Keyframe,
  type MaterialAsset,
  type Mode,
  type Modifier,
  type ModifierType,
  type Pivot,
  type PrimitiveSpec,
  type SceneObject,
  type SelectMode,
  type Shading,
  type Tool,
  type Workspace,
  MODIFIER_LABEL,
} from "./types";

export type RightTab = "tools" | "studio" | "scene" | "props" | "material" | "modify" | "assets" | "learn" | "nodes" | "uv";

type Menu = { x: number; y: number; kind: "view" | "outliner" };

import {checkSlots} from "./finishes";
export type LumenState = {
  bevelSettings?: import("./edgeBevel").BevelSettings;
  trial?: LumenState;
  blueprintUnit?:number;
  doc: Doc;
  past: Doc[];
  future: Doc[];
  revision: number;
  mode: Mode;
  tool: Tool;
  elem: Elem;
  shading: Shading;
  previewLight: "studio" | "warm" | "cool";
  pivot: Pivot;
  beginner: boolean;
  blenderKeys: boolean;
  brush: Brush;
  dynamic:boolean;detailSize:number;mirrorAxis:0|1|2;falloff:number;
  weightBrush?:{obj:string;joint:string;weight:number;radius:number};
  paint:boolean;
  ink:string;
  paintRadius:number;
  stamp?:HTMLImageElement;
  brushRadius: number;
  brushStrength: number;
  symmetryX: boolean;
  snapGrid: boolean;
  snapVert: boolean;
  gridSize: number;
  propFalloff?:"smooth"|"linear"|"sharp"|"constant";
  proportional: boolean;
  propRadius: number;
  showTopology: boolean;
  previewMods: boolean;
  selectedIds: string[];
  activeId: string | null;
  selVerts: number[];
  selEdges: [number, number][];
  selFaces: number[];
  frame: number;
  playing: boolean; preview:boolean; motionPath:boolean; onion:boolean; shot?:string;
  loopAnim: boolean;
  cutRatio: number;
  speed: number;
  exposure: number;
  showGrid: boolean;
  inset?:string;
  isolated: string[] | null;
  paletteOpen: boolean;
  menu: Menu | null;
  toast: string | null;
  modal: null | "automate" | "library" | "inspect" | "add" | "export" | "shortcuts" | "recover";
  rightTab: RightTab;
  sideOpen: boolean;
  timelineOpen: boolean;
  workspace: Workspace;
  soloRecipe?: boolean;
  ortho: boolean;
  selectMode: SelectMode;
  showOnboarding: boolean;
  tutorialStep: number;
  status: string;
  errorText: string | null;
  setStatus: (text: string) => void;
  setError: (text: string | null) => void;
  dismissToast: () => void;
  patchUi: (patch: Partial<LumenState>) => void;
  undo: () => void;
  redo: () => void;
  selectOnly: (id: string | null) => void;
  toggleSelect: (id: string) => void;
  selectAll: () => void;
  clearElementSelection: () => void;
  setElementSelection: (patch: { verts?: number[]; edges?: [number, number][]; faces?: number[] }) => void;
  addPrimitive: (type: PrimitiveSpec["type"], spec?: Partial<PrimitiveSpec>) => void;
  addLight: (light: NonNullable<SceneObject["light"]>) => void;
  addCamera: () => void;
  addEmpty: () => void;
  addArmature: () => void;
  assignWeight: (boneId:string,weight:number)=>void;
  detachSkin: (id:string)=>void;
  bindArmature: (armatureId:string) => void;
  deleteSelection: () => void;
  duplicate: (linked?: boolean) => void;
  joinSelected: () => void;
  separateSelected: () => void;
  applyExtrude: (distance?: number) => void;
  applyInset: (distance?: number) => void;
  applyBevel: (amount?: number) => void;
  applyLoopCut: (faceIndex: number, corner: number) => void;
  applyKnife: (point: Vec3, normal: Vec3) => void;
  applyMerge: () => void;
  applyWeld: (tol?: number) => void;
  applySmooth: (factor?: number) => void;
  applySubdiv: () => void;
  applyRecalc: () => void;
  applyFlip: () => void;
  applyQuads: () => void;
  applyRip: () => void;
  moveSelection: (delta: Vec3, transient?: boolean) => void;
  meshTask?:{label:string;cancel:()=>void};
  editTree:(recipe:(doc:Doc)=>void,status?:string)=>void;
  editDoc:(recipe:(doc:Doc)=>void,status?:string)=>void;
  editMesh:(recipe:(mesh:PolyMesh)=>PolyMesh,status:string)=>void;
  beginChange: () => void;
  writeMesh: (mesh: PolyMesh) => void;
  setTransform: (id: string, patch: Partial<Pick<SceneObject, "position" | "rotation" | "scale">>, transient?: boolean) => void;
  rename: (id: string, name: string) => void;
  setVisible: (id: string, visible: boolean) => void;
  setParent: (id: string, parentId: string | null) => void;
  updatePrimitive: (id: string, spec: PrimitiveSpec) => void;
  setSmooth: (smooth: boolean) => void;
  addModifier: (type: ModifierType) => void;
  updateModifier: (id: string, patch: Partial<Modifier>) => void;
  removeModifier: (id: string, objectId?: string) => void;
  moveModifier: (id: string, dir: -1 | 1) => void;
  applyModifierOp: (id: string) => void;
  updateMaterial: (id: string, patch: Partial<MaterialAsset>) => void;
  applyPreset: (name: string) => void;
  assignMaterial: (materialId: string) => void;
  newMaterial: () => void;
  addKeyframe: () => void;
  deleteKeyframe: (frame?: number, boneId?: string) => void;
  setBoneRotation: (boneId: string, rotation: Vec3, transient?: boolean) => void;
  switchClip: (name:string) => void;
  setFrame: (frame: number) => void;
  loadDoc: (doc: Doc, message?: string) => void;
  newScene: () => void;
  placeCursor: (p: Vec3) => void;
};

function cloneDoc(doc: Doc): Doc {
  return structuredClone(doc);
}

// Explorer changes only scene metadata. Share mesh arrays between these
// snapshots, but isolate the asset wrappers replaced by live sculpt strokes.
function sceneSnapshot(doc:Doc):Doc{
  const copy=structuredClone({...doc,geometries:{} as Doc["geometries"]});
  for(const [id,asset] of Object.entries(doc.geometries))
    copy.geometries[id]=asset.layers?.length||asset.detail?structuredClone(asset):{...asset};
  return copy;
}

function clay(): MaterialAsset {
  const mat = makeMaterial("Clay", MATERIAL_PRESETS[0].patch);
  mat.nodes = [
    { id: uid("n"), type: "color", x: 30, y: 48, color: mat.color },
    { id: uid("n"), type: "output", x: 280, y: 40, roughness: mat.roughness, metalness: mat.metalness, emission: mat.emission },
  ];
  return mat;
}

function meshObject(name: string, geometryId: string, materialId: string, primitive?: PrimitiveSpec | null): SceneObject {
  return {
    id: uid("obj"),
    name,
    kind: "mesh",
    parentId: null,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    geometryId,
    materialId,
    modifiers: [],
    smooth: false,
    keyframes: [],
    primitive: primitive ?? null,
    armatureId: null,
    skin: null,
  };
}

export function defaultDoc(): Doc {
  const mat = clay();
  const spec = defaultSpec("cube");
  const geoId = uid("geo");
  const cube = meshObject("Cube", geoId, mat.id, spec);
  const sun: SceneObject = {
    id: uid("obj"),
    name: "Sun",
    kind: "light",
    light: "directional",
    parentId: null,
    position: [4, 6, 3],
    rotation: [-0.8, 0.5, 0.2],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    modifiers: [],
    smooth: false,
    keyframes: [],
    lightIntensity: 3,
    lightColor: "#fff4e5",
  };
  const fill: SceneObject = {
    id: uid("obj"),
    name: "Fill",
    kind: "light",
    light: "ambient",
    parentId: null,
    position: [0, 2, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    modifiers: [],
    smooth: false,
    keyframes: [],
    lightIntensity: 0.35,
    lightColor: "#c9c4ff",
  };
  const cam: SceneObject = {
    id: uid("obj"),
    name: "Camera",
    kind: "camera",
    parentId: null,
    position: [5.5, 3.6, 6.5],
    rotation: [-0.42, 0.62, 0.18],
    scale: [1, 1, 1],
    visible: true,
    locked: false,
    modifiers: [],
    smooth: false,
    keyframes: [],
    fov: 42,
    focus: 8,
    aperture: 0.02,
  };
  return {
    objects: [cube, sun, fill, cam],
    geometries: { [geoId]: { mesh: meshFromSpec(spec), rev: 1 } },
    materials: [mat],
    cursor: [0, 0, 0],
    settings: { fps: 24, frameStart: 1, frameEnd: 60, interp: "smooth" },
  };
}

function uniqueName(objects: SceneObject[], base: string) {
  const names = new Set(objects.map((o) => o.name));
  if (!names.has(base)) return base;
  let i = 1;
  while (names.has(`${base}.${String(i).padStart(3, "0")}`)) i++;
  return `${base}.${String(i).padStart(3, "0")}`;
}

function activeObject(state: LumenState): SceneObject | undefined {
  return state.doc.objects.find((o) => o.id === state.activeId);
}

function requireMesh(state: LumenState): { obj: SceneObject; mesh: PolyMesh } {
  const obj = activeObject(state);
  if (!obj || obj.kind !== "mesh" || !obj.geometryId) throw new Error("Select a mesh object first.");
  if(obj.locked)throw Error("Unlock this mesh first.");
  const asset = state.doc.geometries[obj.geometryId];
  if (!asset) throw new Error("This object's shape data is missing.");
  return { obj, mesh: asset.mesh };
}

function guard(mesh: PolyMesh) {
  const err = validateMesh(mesh);
  if (err) throw new Error(err);
  return mesh;
}

const seen = typeof localStorage !== "undefined" && localStorage.getItem("lumen.onboarded") === "1";

export const useLumen = create<LumenState>((set, get) => {
  const commit = (recipe: (doc: Doc) => void, status?: string, operation?:"merge"|"tree") => {
    const snap = get().doc;
    const next = operation==="tree"?sceneSnapshot(snap):cloneDoc(snap);
    try {
      recipe(next);
      for(const [id,old] of Object.entries(get().doc.geometries)){
        const current=next.geometries[id];
        if(!current)continue;
        if((old.detail||old.layers?.length)&&!current.detail&&!current.layers?.length&&old.rev!==current.rev)
          throw Error("Commit the detail level or merge sculpt layers before editing geometry.");
      }
      const previous=new Map(get().doc.objects.map(o=>[o.id,o]));
      const liveIds=new Set(next.objects.map(o=>o.id));
      for(const obj of next.objects){
        const old=previous.get(obj.id);
        if(old?.locked&&obj.locked){
          const allowed={...old,visible:obj.visible,folderId:obj.folderId};
          if(JSON.stringify(allowed)!==JSON.stringify(obj)||old.geometryId&&next.geometries[old.geometryId]?.rev!==get().doc.geometries[old.geometryId]?.rev)
            throw Error("Unlock "+obj.name+" first.");
        }
        if(obj.faceMaterials){
          checkSlots(obj)
          const before=old?.geometryId&&get().doc.geometries[old.geometryId]
          const after=next.geometries[obj.geometryId!]
          if(operation!=="merge"&&before&&old?.faceMaterials&&(old.geometryId!==obj.geometryId||before.rev!==after.rev)&&JSON.stringify(before.mesh.faces)!==JSON.stringify(after.mesh.faces))
            throw Error("Clear face finishes before changing topology.")
        }
        if(obj.shapes?.some(x=>x.delta.length!==next.geometries[obj.geometryId!]?.mesh.pos.length))throw Error("Remove shape keys before changing vertex count.");
        if(obj.cache && obj.cache.rev!==next.geometries[obj.geometryId!]?.rev)throw Error("Clear the simulation cache before editing geometry.");
        if(obj.skin && obj.armatureId){
          if(!liveIds.has(obj.armatureId))throw Error("Detach the bound mesh before deleting its armature.");
          if(obj.skin.length*3!==next.geometries[obj.geometryId!].mesh.pos.length)throw Error("Detach the skin before changing vertex count.");
        }
        const b=obj.jointBinding;
        if(!b)continue;
        if(b.joints.some(id=>!liveIds.has(id)))throw Error("Cannot remove a joint used by a mesh. Detach its skin first.");
        if(b.indices.length!==next.geometries[obj.geometryId!].mesh.pos.length/3*4)throw Error("Detach the imported skin before changing vertex count.");
      }
    } catch (err) {
      const text = err instanceof Error ? err.message : "Something went wrong.";
      set({ status: text, toast: text, errorText: text });
      return;
    }
    set({
      doc: next, preview:false,playing:false,
      past: [...get().past, snap].slice(-32),
      future: [],
      revision: get().revision + 1,
      status: status ?? get().status,
      errorText: null,
    });
  };

  const withMesh = (recipe: (mesh: PolyMesh, obj: SceneObject, doc: Doc) => PolyMesh, status: string) => {
    commit((doc) => {
      const state = { ...get(), doc };
      const { obj, mesh } = requireMesh(state as LumenState);
      const live = doc.objects.find((o) => o.id === obj.id)!;
      const geoId = live.geometryId!;
      const result = guard(recipe(cloneMesh(mesh), live, doc));
      doc.geometries[geoId] = { mesh: result, rev: doc.geometries[geoId].rev + 1 };
      for (const o of doc.objects) if (o.geometryId === geoId) o.primitive = null;
    }, status);
  };

  return {
    doc: defaultDoc(),
    past: [],
    future: [],
    revision: 1,
    mode: "object",
    tool: "select",
    elem: "face",
    shading: "solid",
    previewLight: "studio",
    pivot: "median",
    beginner: true,
    blenderKeys: true,
    brush: "draw",
    dynamic:false,detailSize:0.15,mirrorAxis:0,falloff:1,
    paint:false,ink:"#ff781a",paintRadius:18,
    brushRadius: 0.45,
    brushStrength: 0.35,
    symmetryX: false,
    snapGrid: false,
    snapVert: false,
    gridSize: 0.25,
    proportional: false,
    propRadius: 0.8,
    showTopology: false,
    previewMods: true,
    selectedIds: [],
    activeId: null,
    selVerts: [],
    selEdges: [],
    selFaces: [],
    frame: 1,
    playing: false, preview:false,motionPath:false,onion:false,
    loopAnim: true, cutRatio:0.5, speed: 1, exposure: 1.05, showGrid: true, isolated: null,
    paletteOpen: false,
    menu: null,
    toast: null,
    modal: seen ? null : null,
    rightTab: "scene",
    sideOpen: true,
    timelineOpen: false,
    workspace: "layout",
    ortho: false,
    selectMode: "click",
    showOnboarding: !seen,
    tutorialStep: 0,
    status: "Drag empty space to look around. Click the cube to select it.",
    errorText: null,
    setStatus: (text) => set({ status: text }),
    setError: (text) => set({ errorText: text, status: text ?? get().status, toast: text }),
    dismissToast: () => set({ toast: null }),
    patchUi: (patch) => set(patch as Partial<LumenState>),
    undo: () => {
      const { past, doc, future } = get();
      if (past.length === 0) return;
      const prev = past[past.length - 1];
      set({
        doc: prev,preview:false,playing:false,
        isolated: prev.objects.some(o => get().isolated?.includes(o.id)) ? get().isolated : null,
        past: past.slice(0, -1),
        future: [doc, ...future].slice(0, 32),
        revision: get().revision + 1,
        status: "Undid last change.",
        selVerts: [],
        selEdges: [],
        selFaces: [],
      });
    },
    redo: () => {
      const { future, doc, past } = get();
      if (future.length === 0) return;
      const next = future[0];
      set({
        doc: next,preview:false,playing:false,
        isolated: next.objects.some(o => get().isolated?.includes(o.id)) ? get().isolated : null,
        future: future.slice(1),
        past: [...past, doc].slice(-32),
        revision: get().revision + 1,
        status: "Redid change.",
      });
    },
    selectOnly: (id) => set({ selectedIds: id ? [id] : [], activeId: id, selVerts: [], selEdges: [], selFaces: [] }),
    toggleSelect: (id) => {
      const sel = new Set(get().selectedIds);
      if (sel.has(id)) sel.delete(id);
      else sel.add(id);
      const ids = [...sel];
      set({ selectedIds: ids, activeId: ids.includes(get().activeId || "") ? get().activeId : ids[0] ?? null });
    },
    selectAll: () => {
      if (get().mode === "object") {
        const ids = get().doc.objects.filter((o) => o.kind === "mesh").map((o) => o.id);
        set({ selectedIds: ids, activeId: ids[0] ?? null });
        return;
      }
      const mesh = (() => {
        try {
          return requireMesh(get()).mesh;
        } catch {
          return null;
        }
      })();
      if (!mesh) return;
      if (get().elem === "edge") set({ selEdges: edgeList(mesh) });
      if (get().elem === "face") set({ selFaces: mesh.faces.map((_, i) => i) });
      if (get().elem === "vert") set({ selVerts: Array.from({ length: mesh.pos.length / 3 }, (_, i) => i) });
    },
    clearElementSelection: () => set({ selVerts: [], selEdges: [], selFaces: [] }),
    setElementSelection: (patch) => set({
      selVerts: patch.verts ?? get().selVerts,
      selEdges: patch.edges ?? get().selEdges,
      selFaces: patch.faces ?? get().selFaces,
    }),
    addPrimitive: (type, specPatch) => {
      const spec = { ...defaultSpec(type), ...specPatch, type };
      commit((doc) => {
        const matId = doc.materials[0]?.id ?? (() => {
          const m = clay();
          doc.materials.push(m);
          return m.id;
        })();
        const geoId = uid("geo");
        doc.geometries[geoId] = { mesh: meshFromSpec(spec), rev: 1 };
        const obj = meshObject(uniqueName(doc.objects, type[0].toUpperCase() + type.slice(1)), geoId, matId, spec);
        doc.objects.unshift(obj);
        set({ selectedIds: [obj.id], activeId: obj.id, mode: "object", selFaces: [], selVerts: [], selEdges: [] });
      }, `Added a ${type}. Drag the arrows to move it.`);
    },
    addLight: (light) => {
      commit((doc) => {
        const obj: SceneObject = {
          ...meshObject(uniqueName(doc.objects, light[0].toUpperCase() + light.slice(1) + " light"), "", ""),
          kind: "light",
          light,
          geometryId: undefined,
          materialId: undefined,
          position: [2, 3, 2],
          lightIntensity: light === "ambient" ? 0.4 : light === "area" ? 8 : 4,
          lightColor: "#ffffff",
          lightDistance: 12,
          lightAngle: Math.PI / 6,
          lightDecay: 2,
        };
        doc.objects.push(obj);
        set({ selectedIds: [obj.id], activeId: obj.id });
      }, `Added a ${light} light.`);
    },
    addCamera: () => {
      commit((doc) => {
        const obj: SceneObject = {
          ...meshObject(uniqueName(doc.objects, "Camera"), "", ""),
          kind: "camera",
          geometryId: undefined,
          materialId: undefined,
          position: [4, 3, 5],
          rotation: [-0.4, 0.6, 0],
          fov: 45,
          focus: 7,
          aperture: 0.015,
        };
        doc.objects.push(obj);
        set({ selectedIds: [obj.id], activeId: obj.id });
      }, "Added a camera.");
    },
    addEmpty: () => {
      commit((doc) => {
        const obj = meshObject(uniqueName(doc.objects, "Empty"), "", "");
        obj.kind = "empty";
        obj.geometryId = undefined;
        obj.materialId = undefined;
        doc.objects.push(obj);
        set({ selectedIds: [obj.id], activeId: obj.id });
      }, "Added an empty.");
    },
    addArmature: () => {
      commit((doc) => {
        const root: Bone = { id: uid("bone"), name: "Bone", parentId: null, head: [0, 0, 0], tail: [0, 1.2, 0], rotation: [0, 0, 0] };
        const child: Bone = { id: uid("bone"), name: "Bone.001", parentId: root.id, head: [0, 1.2, 0], tail: [0, 2.3, 0], rotation: [0, 0, 0] };
        const obj: SceneObject = {
          ...meshObject(uniqueName(doc.objects, "Armature"), "", ""),
          kind: "armature",
          geometryId: undefined,
          materialId: undefined,
          bones: [root, child],
        };
        doc.objects.push(obj);
        set({ selectedIds: [obj.id], activeId: obj.id });
      }, "Added a two-bone armature. Select a mesh and choose Bind to skin it.");
    },
    assignWeight:(boneId,weight)=>commit(doc=>{
      const obj=doc.objects.find(o=>o.id===get().activeId);
      if(!obj)throw Error("Select a bound mesh.");
      const joints=obj.jointBinding?.joints ?? doc.objects.find(o=>o.id===obj.armatureId)?.bones?.map(b=>b.id) ?? [];
      assignWeight(obj,joints,get().selVerts,boneId,weight);
    },"Updated joint weights."),
    detachSkin: id=>commit(doc=>{
      const obj=doc.objects.find(o=>o.id===id);
      if(!obj)return;
      if(obj.skin)rigCommands(doc,ref=>doc.objects.find(x=>x.id===ref),[]).run("detach",id,null)
      delete obj.jointBinding;
      obj.skin=null;
      obj.armatureId=null;
    },"Skin detached. Rest geometry retained."),
    bindArmature: (armatureId) => {
      commit((doc) => {
        const meshObj = doc.objects.find((o) => o.id === get().activeId && o.kind === "mesh");
        const armature = doc.objects.find(o=>o.id===armatureId && o.kind==="armature");
        if (!meshObj?.geometryId || !armature?.bones) throw new Error("Select a mesh, and have an armature in the scene, then press Bind.");
        rigCommands(doc,ref=>doc.objects.find(x=>x.id===ref),[]).run("bind",armature.id,[[meshObj.id,"automatic"]],{rebind:true})

      }, "Bound mesh using nearest bone weights.");
    },
    deleteSelection: () => {
      const s = get();
      if (s.mode !== "object" && s.activeId) {
        withMesh((mesh) => {
          if (s.elem === "face" && s.selFaces.length) return deleteFaces(mesh, s.selFaces);
          if (s.elem === "vert" && s.selVerts.length) return deleteVerts(mesh, s.selVerts);
          if (s.elem === "edge" && s.selEdges.length) return dissolveEdges(mesh, s.selEdges);
          throw new Error("Select faces, edges, or vertices to delete.");
        }, "Deleted selection.");
        set({ selFaces: [], selVerts: [], selEdges: [] });
        return;
      }
      commit((doc) => {
        const drop = new Set(s.selectedIds);
        if (drop.size === 0 && s.activeId) drop.add(s.activeId);
        if (drop.size === 0) throw new Error("Nothing is selected.");
        if(doc.objects.some(o=>o.locked&&drop.has(o.id)))throw Error("Unlock selected objects before deleting.");
        const hierarchy=new Map(doc.objects.map(o=>[o.id,o]));
        for(const obj of doc.objects) if(ancestors(obj,hierarchy).some(o=>drop.has(o.id)) && !drop.has(obj.id)) throw Error("Select the children too or unparent them first.");
        doc.objects = doc.objects.filter((o) => !drop.has(o.id));
        const used = new Set(doc.objects.map((o) => o.geometryId).filter(Boolean) as string[]);
        for (const id of Object.keys(doc.geometries)) if (!used.has(id)) delete doc.geometries[id];
        set({ selectedIds: [], activeId: null });
      }, "Deleted selection.");
    },
    duplicate: (linked = false) => {
      commit((doc) => {
        const ids = get().selectedIds.length ? get().selectedIds : get().activeId ? [get().activeId] : [];
        if (ids.length === 0) throw new Error("Select something to duplicate.");
        const created: string[] = [];
        for (const id of ids) {
          const src = doc.objects.find((o) => o.id === id);
          if (!src) continue;
          const copy = structuredClone(src);
          copy.id = uid("obj");
          copy.modifiers = copy.modifiers.map(m => ({ ...m, id: uid("mod") }));
          copy.name = uniqueName(doc.objects, src.name);
          copy.position = [src.position[0] + 0.4, src.position[1], src.position[2] + 0.4];
          if (src.geometryId && !linked) {
            const geoId = uid("geo");
            doc.geometries[geoId] = { mesh: cloneMesh(doc.geometries[src.geometryId].mesh), rev: 1 };
            copy.geometryId = geoId;
            if(copy.cache)copy.cache.rev=1;
          }
          doc.objects.push(copy);
          created.push(copy.id);
        }
        set({ selectedIds: created, activeId: created[0] ?? null });
      }, linked ? "Linked duplicate shares the same shape." : "Duplicated.");
    },
    joinSelected: () => {
      const {selectedIds,activeId,revision}=get();
      let id="";
      commit(doc=>{id=mergeMeshes(doc,selectedIds,activeId)},"Merged meshes into the active object.","merge");
      if(get().revision!==revision)set({activeId:id,selectedIds:[id],mode:"object",selFaces:[],selEdges:[],selVerts:[]});
    },
    separateSelected: () => {
      const faces = get().selFaces;
      if (get().mode !== "edit" || faces.length === 0) {
        set({ status: "In Edit mode, select faces, then Separate.", toast: "Select faces in Edit mode first." });
        return;
      }
      commit((doc) => {
        const { obj, mesh } = requireMesh({ ...get(), doc } as LumenState);
        const parts = separateFaces(mesh, faces);
        const geoId = obj.id ? obj.geometryId! : obj.geometryId!;
        const live = doc.objects.find((o) => o.id === obj.id)!;
        doc.geometries[geoId] = { mesh: guard(parts.keep), rev: doc.geometries[geoId].rev + 1 };
        const newId = uid("geo");
        doc.geometries[newId] = { mesh: guard(parts.split), rev: 1 };
        const copy = structuredClone(live);
        copy.id = uid("obj");
        copy.name = uniqueName(doc.objects, live.name);
        copy.geometryId = newId;
        copy.primitive = null;
        live.primitive = null;
        doc.objects.push(copy);
        set({ selFaces: [], activeId: copy.id, selectedIds: [copy.id] });
      }, "Separated selected faces into a new object.");
    },
    applyExtrude: (distance = 0.4) => {
      const faces = get().selFaces;
      if (faces.length === 0) {
        set({ status: "Select one or more faces, then Extrude.", toast: "Select faces first (Edit mode, face selection)." });
        return;
      }
      withMesh((mesh) => extrudeFaces(mesh, faces, distance), `Extruded by ${distance.toFixed(2)}.`);
    },
    applyInset: (distance = 0.15) => {
      const faces = get().selFaces;
      if (faces.length === 0) {
        set({ status: "Select faces, then Inset.", toast: "Select faces first." });
        return;
      }
      withMesh((mesh) => insetFaces(mesh, faces, distance), "Inset faces.");
    },
    applyBevel: (amount = 0.12) => {
      withMesh((mesh) => bevelAll(mesh, amount), "Beveled all edges. This chamfers the whole object.");
    },
    applyLoopCut: (faceIndex, corner) => {
      let message = "Added a loop cut.";
      withMesh((mesh) => {
        const res = loopCut(mesh, faceIndex, corner, get().cutRatio);
        if (res.error) throw new Error(res.error);
        return res.mesh;
      }, message);
      void message;
    },
    applyKnife: (point, normal) => {
      withMesh((mesh, obj) => {
        const localPoint = worldToLocal(point, obj);
        const localNormal = worldDirToLocal(normal, obj);
        return cutPlane(mesh, localPoint, localNormal);
      }, "Cut the mesh with the knife plane.");
    },
    applyMerge: () => {
      const verts = get().selVerts;
      if (verts.length < 2) {
        set({ status: "Select at least two vertices, then Merge.", toast: "Switch to vertex selection and pick two or more vertices." });
        return;
      }
      withMesh((mesh) => mergeVerts(mesh, verts), "Merged vertices to their center.");
      set({ selVerts: [] });
    },
    applyWeld: (tol = 0.001) => withMesh((mesh) => weld(mesh, tol), "Welded vertices that were almost touching."),
    applySmooth: (factor = 0.5) => {
      const sel = get().selVerts;
      withMesh((mesh) => laplacianSmooth(mesh, sel.length ? sel : null, factor, 1), "Smoothed vertices.");
    },
    applySubdiv: () => withMesh((mesh) => catmullClark(mesh), "Subdivided with Catmull-Clark. This is destructive."),
    applyRecalc: () => withMesh((mesh) => recalcOutward(mesh), "Recalculated normals to face outward."),
    applyFlip: () => {
      const faces = get().selFaces;
      withMesh((mesh) => flipFaces(mesh, faces.length ? faces : null), "Flipped normals.");
    },
    applyQuads: () => withMesh((mesh) => coplanarToQuads(mesh), "Merged coplanar triangles into quads where possible."),
    applyRip: () => {
      const faces = get().selFaces;
      if (!faces.length) {
        set({ toast: "Select faces to split off their corners.", status: "Select faces first." });
        return;
      }
      withMesh((mesh) => ripFaces(mesh, faces), "Ripped selected faces so they no longer share vertices.");
    },
    moveSelection: (delta, transient = false) => {
      const s = get();
      const apply = (doc: Doc) => {
        const { obj, mesh } = requireMesh({ ...s, doc } as LumenState);
        const weights = s.proportional ? proportionalWeights(mesh, s.selVerts, s.propRadius,s.propFalloff) : undefined;
        let next = moveVerts(mesh, s.selVerts, delta, weights);
        if (s.symmetryX) {
          const partners = symmetryPartners(next, 0, 0.02);
          const extra = new Map<number, number>();
          for (const i of s.selVerts) {
            const p = partners[i];
            if (p >= 0 && p !== i) extra.set(p, 1);
          }
          if (extra.size) next = moveVerts(next, [], [-delta[0], delta[1], delta[2]], extra);
        }
        const geoId = obj.geometryId!;
        doc.geometries[geoId] = { mesh: next, rev: doc.geometries[geoId].rev + 1 };
      };
      if (transient) {
        const doc = get().doc;
        try {
          apply(doc);
        } catch (err) {
          set({ status: err instanceof Error ? err.message : "Move failed" });
          return;
        }
        set({ revision: get().revision + 1 });
        return;
      }
      commit(apply, "Moved vertices.");
    },
    editTree:(recipe,status)=>commit(recipe,status,"tree"),
    editDoc:commit, editMesh:withMesh,
    beginChange: () => {
      const snap = cloneDoc(get().doc);
      set({ past: [...get().past, snap].slice(-32), future: [] });
    },
    writeMesh: (mesh) => {
      const { obj } = (() => {
        try {
          return requireMesh(get());
        } catch {
          return { obj: undefined as SceneObject | undefined };
        }
      })();
      if (!obj?.geometryId) return;
      if(get().doc.objects.some(o=>o.geometryId===obj.geometryId&&o.locked)){set({toast:"Unlock linked meshes first."});return;}
      const protectedMesh=get().doc.objects.some(o=>o.geometryId===obj.geometryId && (o.jointBinding || o.skin));
      const err = protectedMesh && mesh.pos.length!==get().doc.geometries[obj.geometryId].mesh.pos.length
        ? "Detach the skin before changing vertex count." : validateMesh(mesh);
      if (err) {
        set({ status: err, toast: err });
        return;
      }
      const doc = get().doc;
      const geoId = obj.geometryId;
      const asset=doc.geometries[geoId];
      if(doc.objects.some(o=>o.geometryId===geoId&&o.faceMaterials)&&JSON.stringify(asset.mesh.faces)!==JSON.stringify(mesh.faces)){
        set({toast:"Clear face finishes before changing topology."});return
      }
      if((asset.detail||asset.layers?.length)&&get().mode!=="sculpt"){
        set({toast:"Commit detail or merge layers before editing."});return;
      }
      const layer=asset.layers?.[asset.activeLayer??-1];
      if(layer && get().mode==="sculpt"){
        if(layer.amount===0){set({toast:"Increase layer strength to sculpt."});return;}
        for(let i=0;i<mesh.pos.length;i++)layer.delta[i]+=(mesh.pos[i]-asset.mesh.pos[i])/layer.amount;
      }
      asset.mesh=mesh;asset.rev++;
      for (const o of doc.objects) if (o.geometryId === geoId) o.primitive = null;
      set({ revision: get().revision + 1 });
    },
    setTransform: (id, patch, transient = false) => {
      const apply = (doc: Doc) => {
        const obj = doc.objects.find((o) => o.id === id);
        if (!obj || obj.locked) return;
        if (patch.position) obj.position = [...patch.position];
        if (patch.rotation) obj.rotation = [...patch.rotation];
        if (patch.scale) obj.scale = [...patch.scale];
      };
      if (transient) {
        apply(get().doc);
        set({ revision: get().revision + 1 });
        return;
      }
      commit(apply);
    },
    rename: (id, name) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === id);
      if (obj) obj.name = name.trim() || obj.name;
    }),
    setVisible: (id, visible) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === id);
      if (obj) obj.visible = visible;
    }),
    setParent: (id, parentId) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === id);
      if (!obj) return;
      if (parentId === id) throw new Error("An object cannot be its own parent.");
      obj.parentId = parentId;
      ancestors(obj,new Map(doc.objects.map(o=>[o.id,o])));
    }),
    updatePrimitive: (id, spec) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === id);
      if (!obj?.geometryId) return;
      obj.primitive = spec;
      doc.geometries[obj.geometryId] = { mesh: meshFromSpec(spec), rev: doc.geometries[obj.geometryId].rev + 1 };
    }, "Updated shape settings."),
    setSmooth: (smooth) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === get().activeId);
      if (obj) obj.smooth = smooth;
    }, smooth ? "Smooth shading." : "Flat shading."),
    addModifier: (type) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === get().activeId && o.kind === "mesh");
      if (!obj) throw new Error("Select a mesh to add a modifier.");
      const mod: Modifier = {
        id: uid("mod"),
        type,
        enabled: true,
        name: MODIFIER_LABEL[type],
        levels: 1,
        axis: "x",
        count: 3,
        offset: [2.2, 0, 0],
        amount: 0.1,
        thickness: 0.12,
        operation: "difference",
        ratio: 0.5,
        strength: 0.2,
        scale: 1.2,
        deform: "bend",
        angle: 0.8,
        iterations: 2,
      };
      if(type==="shrinkwrap"){mod.amount=0;mod.strength=1;}
      obj.modifiers.push(mod);
    }, `Added ${MODIFIER_LABEL[type]}. It is non-destructive until you apply it.`),
    updateModifier: (id, patch) => commit((doc) => {
      for (const obj of doc.objects) {
        const mod = obj.modifiers.find((m) => m.id === id);
        if (mod) Object.assign(mod, patch);
      }
    }),
    removeModifier: (id, objectId) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === (objectId ?? get().activeId));
      if (!obj) return;
      obj.modifiers = obj.modifiers.filter((m) => m.id !== id);
    }, "Removed modifier."),
    moveModifier: (id, dir) => commit((doc) => {
      const obj = doc.objects.find((o) => o.modifiers.some((m) => m.id === id));
      if (!obj) return;
      const i = obj.modifiers.findIndex((m) => m.id === id);
      const j = i + dir;
      if (j < 0 || j >= obj.modifiers.length) return;
      const [m] = obj.modifiers.splice(i, 1);
      obj.modifiers.splice(j, 0, m);
    }),
    applyModifierOp: (id) => {
      commit((doc) => {
        const obj = doc.objects.find((o) => o.modifiers.some((m) => m.id === id));
        if (!obj?.geometryId) throw new Error("No modifier to apply.");
        const index = obj.modifiers.findIndex((m) => m.id === id);
        const upto = obj.modifiers.slice(0, index + 1);
        const only = { ...obj, modifiers: upto };
        const fakeDoc = { ...doc, objects: doc.objects.map((o) => (o.id === obj.id ? only : o)) };
        const applied = evaluateMesh(only, fakeDoc, { applySkin: false });
        doc.geometries[obj.geometryId] = { mesh: guard(applied), rev: doc.geometries[obj.geometryId].rev + 1 };
        obj.modifiers = obj.modifiers.slice(index + 1);
        obj.primitive = null;
      }, "Applied modifier onto the base shape.");
    },
    updateMaterial: (id, patch) => commit((doc) => {
      const mat = doc.materials.find((m) => m.id === id);
      if (!mat) return;
      Object.assign(mat, patch);
    }),
    applyPreset: (name) => {
      const preset = MATERIAL_PRESETS.find((p) => p.name === name);
      if (!preset) return;
      commit((doc) => {
        const obj = doc.objects.find((o) => o.id === get().activeId);
        const mat = doc.materials.find((m) => m.id === obj?.materialId) ?? doc.materials[0];
        if (!mat) return;
        Object.assign(mat,{clearcoat:0,clearcoatRoughness:0,iridescence:0,ior:1.45,thickness:.5}, preset.patch, { useNodes: false, name: preset.name });
        if (obj && obj.kind === "mesh") obj.materialId = mat.id;
      }, `Applied ${name}.`);
    },
    assignMaterial: (materialId) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === get().activeId && o.kind === "mesh");
      if (!obj) throw new Error("Select a mesh to assign a material.");
      obj.materialId = materialId;
    }),
    newMaterial: () => commit((doc) => {
      const mat = makeMaterial(uniqueName(doc.objects, "Material").replace(/\.\d+$/, "") || `Material ${doc.materials.length + 1}`);
      mat.name = `Material ${doc.materials.length + 1}`;
      doc.materials.push(mat);
      const obj = doc.objects.find((o) => o.id === get().activeId && o.kind === "mesh");
      if (obj) obj.materialId = mat.id;
    }, "Created a material."),
    addKeyframe: () => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === get().activeId);
      if (!obj) throw new Error("Select an object to keyframe.");
      const frame = get().frame;
      const key: Keyframe = { frame, position: [...obj.position], rotation: [...obj.rotation], scale: [...obj.scale] };
      if(obj.shapes?.length) key.shapes=Object.fromEntries(obj.shapes.map(x=>[x.id,x.weight]));
      obj.keyframes = upsertKey(obj.keyframes, key);
      for(const bone of obj.bones ?? []) obj.keyframes=upsertKey(obj.keyframes,{frame,boneId:bone.id,boneRotation:[...bone.rotation],boneOffset:bone.offset?.slice() as Vec3|undefined});
    }, "Keyframe added for location, rotation, and scale."),
    deleteKeyframe: (frame, boneId) => commit((doc) => {
      const obj = doc.objects.find((o) => o.id === get().activeId);
      if (!obj) return;
      const f = frame ?? get().frame;
      obj.keyframes = obj.keyframes.filter(k => k.frame !== f || (boneId !== undefined && k.boneId !== boneId));
    }, "Deleted keyframe."),
    setBoneRotation: (boneId, rotation, transient = false) => {
      const apply = (doc: Doc) => {
        for (const obj of doc.objects) {
          const bone = obj.bones?.find((b) => b.id === boneId);
          if (bone) bone.rotation = limitRotation(rotation,bone.limits);
        }
      };
      if (transient) {
        apply(get().doc);
        set({ revision: get().revision + 1 });
        return;
      }
      commit(apply);
    },
    switchClip: name => commit(doc=>{
      for (const o of doc.objects) {
        const clip=o.otherClips?.find(c=>c.name===name);
        if (!clip) continue;
        clip.name=o.clipName ?? "Timeline";
        o.clipName=name;
        [o.keyframes,clip.keys]=[clip.keys,o.keyframes];
      }
      const end=doc.objects.reduce((v,x)=>x.keyframes.reduce((n,k)=>Math.max(n,Math.ceil(k.frame)),v),doc.settings.frameStart)
      if(end>doc.settings.frameStart)doc.settings.frameEnd=end
    },"Switched animation clip."),
    setFrame: (frame) => set({ frame, preview:true }),
    loadDoc: (doc, message) => set({
      doc,
      past: [], isolated: null, playing:false, preview:false, shot:undefined,inset:undefined, frame:1, selVerts:[], selEdges:[], selFaces:[],
      future: [],
      revision: get().revision + 1,
      selectedIds: [],
      activeId: doc.objects[0]?.id ?? null,
      status: message ?? "Project loaded.",
      errorText: null,
    }),
    newScene: () => set({
      doc: defaultDoc(),
      past: [], isolated: null, playing:false, preview:false, shot:undefined,inset:undefined, frame:1, selVerts:[], selEdges:[], selFaces:[],
      future: [],
      revision: get().revision + 1,
      selectedIds: [],
      activeId: null,
      status: "New scene.",
    }),
    placeCursor: (p) => commit((doc) => {
      doc.cursor = [...p];
    }, "Moved the 3D cursor."),
  };
});

function matrixOf(obj: SceneObject): number[] {
  return objectMatrixElements(obj,useLumen.getState().doc);
}

function invertMatrix(e: number[]): number[] {
  return new THREE.Matrix4().fromArray(e).invert().elements.slice();
}

function worldToLocal(p: Vec3, obj: SceneObject): Vec3 {
  const inv = invertMatrix(matrixOf(obj));
  const x = p[0], y = p[1], z = p[2];
  return [
    inv[0] * x + inv[4] * y + inv[8] * z + inv[12],
    inv[1] * x + inv[5] * y + inv[9] * z + inv[13],
    inv[2] * x + inv[6] * y + inv[10] * z + inv[14],
  ];
}

function worldDirToLocal(d: Vec3, obj: SceneObject): Vec3 {
  const inv = invertMatrix(matrixOf(obj));
  return [
    inv[0] * d[0] + inv[4] * d[1] + inv[8] * d[2],
    inv[1] * d[0] + inv[5] * d[1] + inv[9] * d[2],
    inv[2] * d[0] + inv[6] * d[1] + inv[10] * d[2],
  ];
}

// Preview on a detached document so even transient gizmo and sculpt writes stay local.
export function startTrial(){
 const s=useLumen.getState()
 if(s.trial)return
 useLumen.setState({trial:s,doc:structuredClone(s.doc),past:[],future:[],revision:s.revision+1,playing:false,preview:false,mode:"object",tool:"select",workspace:"playground",rightTab:"tools",timelineOpen:true,sideOpen:true,shading:"material",modal:null,isolated:null})
}
export function finishTrial(keep:boolean){
 const s=useLumen.getState(),base=s.trial
 if(!base)return
 const saved=keep?{doc:s.doc,past:[...base.past,base.doc].slice(-32),future:[],activeId:s.activeId,selectedIds:s.selectedIds,selVerts:[],selEdges:[],selFaces:[],isolated:null,mode:"object" as const}:{}
 useLumen.setState({...base,...saved,trial:undefined,revision:s.revision+1,playing:false,preview:false,modal:null,status:keep?"Kept playground changes. Undo restores the original scene.":"Restored original scene."},true)
}
