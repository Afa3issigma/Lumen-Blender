import type { PolyMesh } from "./mesh";

export type Vec3 = [number, number, number];

export type Mode = "object" | "edit" | "sculpt" | "material";
export type Tool = "select" | "move" | "rotate" | "scale" | "extrude" | "inset" | "bevel" | "loopcut" | "knife" | "merge";
export type Elem = "vert" | "edge" | "face";
export type Shading = "wire" | "solid" | "material" | "rendered";
export type Pivot = "median" | "bbox" | "cursor" | "individual";
export type Brush = "mask" | "erase" | "draw" | "smooth" | "grab" | "inflate" | "flatten" | "crease" | "pinch" | "clay";
export type Interp = "linear" | "constant" | "smooth";
export type Workspace = "blueprint" | "generator" | "playground" | "layout" | "modeling" | "sculpting" | "uv" | "shading" | "animation" | "rendering";
export type SelectMode = "click" | "box" | "lasso";
export type ViewAxis = "front" | "back" | "left" | "right" | "top" | "bottom";

export type ModifierType =
  | "geometry" | "shrinkwrap"
  | "subsurf"
  | "mirror"
  | "array"
  | "bevel"
  | "solidify"
  | "boolean"
  | "decimate"
  | "displace"
  | "smooth"
  | "triangulate"
  | "deform";

export type Modifier = {
  recipe?:import("./generator").Recipe;
  id: string;
  type: ModifierType;
  enabled: boolean;
  name: string;
  graph?: import("./creation").GeoNode[];
  output?: number;
  profile?:number;
  segments?:number;
  levels?: number;
  axis?: "x" | "y" | "z";
  count?: number;
  offset?: Vec3;
  amount?: number;
  thickness?: number;
  targetId?: string;
  operation?: "union" | "difference" | "intersection";
  ratio?: number;
  strength?: number;
  scale?: number;
  deform?: "bend" | "twist" | "taper";
  angle?: number;
  iterations?: number;
};

export type Keyframe = {
  source?: Partial<Record<import("./tracks").Channel,import("./tracks").SourceSample>>;
  frame: number;
  position?: Vec3;
  rotation?: Vec3;
  scale?: Vec3;
  boneId?: string;
  boneOffset?: Vec3;
  boneRotation?: Vec3;
  ease?: Interp | [number, number];
  shapes?: Record<string,number>;
};

export type BodySettings = { type:"box"|"sphere"|"static"|"cloth"|"soft"; mass:number; bounce:number; velocity:Vec3; pins?:number[]; tether?:string };
export type Bone = {
  offset?: Vec3;
  limits?: {min: Vec3;max: Vec3};
  id: string;
  name: string;
  parentId: string | null;
  head: Vec3;
  tail: Vec3;
  rotation: Vec3;
};

export type MaterialNode = {
  id: string;
  type: "output" | "color" | "value" | "noise" | "checker" | "rings" | "wave" | "gradient" | "mix";
  x: number;
  y: number;
  color?: string;
  colorA?: string;
  colorB?: string;
  value?: number;
  scale?: number;
  factor?: number;
  roughness?: number;
  metalness?: number;
  emission?: string;
};

export type NodeLink = { id: string; from: string; to: string; input: "color" | "factor" | "roughness" | "metalness" | "emission" };

export type MaterialAsset = {
  id: string;
  name: string;
  color: string;
  roughness: number;
  metalness: number;
  opacity: number;
  transmission: number;
  emission: string;
  emissionIntensity: number;
  mapUrl?: string | null;
  roughnessUrl?:string|null;
  metalnessUrl?:string|null;
  emissionUrl?:string|null;
  clearcoat?:number;
  clearcoatRoughness?:number;
  thickness?:number;
  iridescence?:number;
  ior?:number;
  normalUrl?: string | null;
  useNodes: boolean;
  nodes: MaterialNode[];
  links: NodeLink[];
};

export type PrimitiveSpec = {
  type: "cube" | "sphere" | "cylinder" | "cone" | "plane" | "torus" | "capsule" | "rounded";
  width: number;
  height: number;
  depth: number;
  radius: number;
  tube: number;
  segments: number;
  rings: number;
};

export type JointBinding = { joints:string[]; inverses:number[][]; indices:number[]; weights:number[] };

export type SceneObject = {
  folderId?:string;
  collection?: string;
  id: string;
  name: string;
  kind: "mesh" | "light" | "camera" | "empty" | "armature";
  light?: "directional" | "point" | "spot" | "ambient" | "area";
  parentId: string | null;
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
  visible: boolean;
  locked: boolean;
  geometryId?: string;
  metadata?: Record<string, unknown>;
  materialId?: string;
  faceMaterials?: Record<number,string>;
  modifiers: Modifier[];
  smooth: boolean;
  normalWeight?: number;
  keyframes: Keyframe[];
  body?: BodySettings;
  poses?: {name:string; offsets?:Record<string,Vec3>; rotations:Record<string,Vec3>}[];
  shapes?: {id:string;name:string;weight:number;delta:number[]}[];
  cache?: {start:number; frames:number[][]; rev:number; clip:string};
  clipName?: string;
  otherClips?: {name:string; keys:Keyframe[]}[];
  primitive?: PrimitiveSpec | null;
  lightIntensity?: number;
  lightColor?: string;
  lightDistance?: number;
  lightAngle?: number;
  lightDecay?: number;
  fov?: number;
  focus?: number;
  aperture?: number;
  bones?: Bone[];
  jointBinding?: JointBinding;
  vertexGroups?: Record<string,number[]>;
  bindMatrix?: number[];
  lockedWeights?: string[];
  motionBackup?: {clipName?:string; keyframes:Keyframe[]; otherClips?:SceneObject["otherClips"]; position:Vec3; rotation:Vec3; scale:Vec3};
  armatureId?: string | null;
  skin?: { boneId: string; weight: number }[][] | null;
};

export type GeoAsset = { detail?:import("./detail").Detail;layers?:import("./detail").Layer[];activeLayer?:number;mesh: PolyMesh; rev: number };

export type DocSettings = {
  studio?:import("./studioCore").RenderOptions;
  fps: number;
  frameStart: number;
  frameEnd: number;
  interp: Interp;
  gravity?:number; wind?:Vec3; floor?:number;
};

export type Doc = {
  folders?:import("./sceneTree").Folder[];
  objects: SceneObject[];
  geometries: Record<string, GeoAsset>;
  materials: MaterialAsset[];
  cursor: Vec3;
  settings: DocSettings;
};

export function uid(prefix = "id"): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}${Date.now().toString(36).slice(-4)}`;
}

export const MODIFIER_LABEL: Record<ModifierType, string> = {
  geometry: "Geometry nodes", shrinkwrap:"Shrinkwrap",
  subsurf: "Subdivision Surface",
  mirror: "Mirror",
  array: "Array",
  bevel: "Bevel",
  solidify: "Solidify",
  boolean: "Boolean",
  decimate: "Decimate",
  displace: "Displace",
  smooth: "Smooth",
  triangulate: "Triangulate",
  deform: "Simple Deform",
};
