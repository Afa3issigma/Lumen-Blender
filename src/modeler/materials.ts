import type { MaterialAsset, MaterialNode } from "./types";
import { uid } from "./types";

export type BakedMaterial = {
  color: string;
  roughness: number;
  metalness: number;
  emission: string;
  emissionIntensity: number;
  opacity: number;
  transmission: number;
  mapCanvas: HTMLCanvasElement | null;
};

export const MATERIAL_PRESETS: { name: string; patch: Partial<MaterialAsset>; blurb: string }[] = [
  { name: "Clay", blurb: "Soft matte, easy to read in the viewport.", patch: { color: "#d7b59a", roughness: 0.86, metalness: 0, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  {name:"Pearl",blurb:"Iridescent finish with a glossy coat.",patch:{color:"#e2ddff",roughness:.24,metalness:.14,iridescence:.92,clearcoat:1,clearcoatRoughness:.09,ior:1.55,opacity:1,transmission:0,emission:"#000000",emissionIntensity:0}},
  { name: "Plastic", blurb: "Smooth colored plastic.", patch: { color: "#8ea4b4", roughness: 0.32, metalness: 0, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  { name: "Brushed metal", blurb: "Gray metal with a little roughness.", patch: { color: "#c5ccd4", roughness: 0.38, metalness: 1, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  { name: "Gold", blurb: "Warm metallic gold.", patch: { color: "#e0b44a", roughness: 0.28, metalness: 1, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  { name: "Glass", blurb: "Clear and refractive. Looks best in Rendered view.", patch: { color: "#eef6ff", roughness: 0.04, metalness: 0, opacity: 1, transmission: 0.95, emission: "#000000", emissionIntensity: 0 } },
  { name: "Rubber", blurb: "Dark and very matte.", patch: { color: "#2a2a30", roughness: 0.95, metalness: 0, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  { name: "Ceramic", blurb: "Slightly shiny white.", patch: { color: "#f4f1ea", roughness: 0.22, metalness: 0, opacity: 1, transmission: 0, emission: "#000000", emissionIntensity: 0 } },
  { name: "Glow", blurb: "Emits a warm light.", patch: { color: "#1c1a17", roughness: 0.5, metalness: 0, opacity: 1, transmission: 0, emission: "#f0e6d0", emissionIntensity: 2.2 } },
];

export function makeMaterial(name: string, patch: Partial<MaterialAsset> = {}): MaterialAsset {
  return {
    id: uid("mat"),
    name,
    color: "#d7b59a",
    roughness: 0.7,
    metalness: 0,
    opacity: 1,
    transmission: 0,
    emission: "#000000",
    emissionIntensity: 0,
    mapUrl: null,
    normalUrl: null,
    useNodes: false,
    nodes: [
      { id: uid("n"), type: "color", x: 24, y: 40, color: "#d7b59a" },
      { id: uid("n"), type: "output", x: 260, y: 36, roughness: 0.7, metalness: 0, emission: "#000000" },
    ],
    links: [],
    ...patch,
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0");
  return [parseInt(n.slice(0, 2), 16) || 0, parseInt(n.slice(2, 4), 16) || 0, parseInt(n.slice(4, 6), 16) || 0];
}

function rgbToHex(r: number, g: number, b: number): string {
  const c = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${c(r)}${c(g)}${c(b)}`;
}

function mixHex(a: string, b: string, t: number): string {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t);
}

function hash(ix: number, iy: number): number {
  let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

const pattern=(node:MaterialNode)=>["noise","checker","wave","rings","gradient"].includes(node.type)
function paintPattern(node: MaterialNode): HTMLCanvasElement | null {
  if (typeof document === "undefined") return null;
  if (!pattern(node)) return null;
  const canvas = document.createElement("canvas");
  canvas.width = 128;
  canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(128, 128);
  img.data.set(patternPixels(node))
  ctx.putImageData(img,0,0)
  return canvas
}
export function patternPixels(node:MaterialNode){
  const img={data:new Uint8ClampedArray(128*128*4)}
  const scale = Math.max(1, node.scale ?? 6);
  const A = hexToRgb(node.colorA || "#111111");
  const B = hexToRgb(node.colorB || "#eeeeee");
  for (let y = 0; y < 128; y++) {
    for (let x = 0; x < 128; x++) {
      let t = 0;
      if(node.type==="gradient")t=(x/128*scale)%1
      else if(node.type==="wave")t=.5+.5*Math.sin(Math.PI*2*(x/128*scale+.24*Math.sin(y*Math.PI/32)))
      else if(node.type==="rings")t=.5+.5*Math.cos(Math.PI*2*scale*Math.hypot(x-64,y-64)/64)
      else if (node.type === "checker") {
        const cx = Math.floor((x / 128) * scale);
        const cy = Math.floor((y / 128) * scale);
        t = (cx + cy) % 2 === 0 ? 0 : 1;
      } else {
        const nx = Math.floor((x / 128) * scale * 4);
        const ny = Math.floor((y / 128) * scale * 4);
        t = hash(nx, ny);
      }
      const i = (y * 128 + x) * 4;
      img.data[i] = A[0] + (B[0] - A[0]) * t;
      img.data[i + 1] = A[1] + (B[1] - A[1]) * t;
      img.data[i + 2] = A[2] + (B[2] - A[2]) * t;
      img.data[i + 3] = 255;
    }
  }
  return img.data;
}

export function bakeMaterial(mat: MaterialAsset): BakedMaterial {
  const base: BakedMaterial = {
    color: mat.color,
    roughness: mat.roughness,
    metalness: mat.metalness,
    emission: mat.emission,
    emissionIntensity: mat.emissionIntensity,
    opacity: mat.opacity,
    transmission: mat.transmission,
    mapCanvas: null,
  };
  if (!mat.useNodes) return base;
  const byId = new Map(mat.nodes.map((n) => [n.id, n]));
  const incoming = new Map<string, { from: MaterialNode; input: string }[]>();
  for (const link of mat.links) {
    const from = byId.get(link.from);
    if (!from) continue;
    const arr = incoming.get(link.to) ?? [];
    arr.push({ from, input: link.input });
    incoming.set(link.to, arr);
  }
  const output = mat.nodes.find((n) => n.type === "output");
  if (!output) return base;
  const colorLink = (incoming.get(output.id) ?? []).find((l) => l.input === "color");
  if (colorLink) {
    const node = colorLink.from;
    if (node.type === "color" && node.color) base.color = node.color;
    if (pattern(node)) {
      base.mapCanvas = paintPattern(node);
      base.color = "#ffffff";
    }
    if (node.type === "mix") {
      const ins = incoming.get(node.id) ?? [];
      const a = ins.find((l) => l.input === "color")?.from;
      const colors = ins.filter((l) => l.input === "color").map((l) => l.from);
      const c0 = colors[0]?.type === "color" ? colors[0].color || "#888" : "#888888";
      const c1 = colors[1]?.type === "color" ? colors[1].color || "#ffffff" : a?.color || "#ffffff";
      base.color = mixHex(c0, c1, node.factor ?? 0.5);
      if (typeof document!=="undefined" && colors.some(pattern)) {
        const canvas=document.createElement("canvas");
        canvas.width=canvas.height=128;
        const ctx=canvas.getContext("2d")!;
        for(let i=0;i<2;i++){
          ctx.globalAlpha=i===0?1:node.factor??.5;
          const pattern=colors[i]&&paintPattern(colors[i]);
          if(pattern)ctx.drawImage(pattern,0,0);
          else {ctx.fillStyle=colors[i]?.color??"#888888";ctx.fillRect(0,0,128,128)}
        }
        base.mapCanvas=canvas;base.color="#ffffff";
      }
    }
  }
  const rough = (incoming.get(output.id) ?? []).find((l) => l.input === "roughness");
  if (rough?.from.type === "value" && rough.from.value !== undefined) base.roughness = rough.from.value;
  else if (output.roughness !== undefined) base.roughness = output.roughness;
  const metal = (incoming.get(output.id) ?? []).find((l) => l.input === "metalness");
  if (metal?.from.type === "value" && metal.from.value !== undefined) base.metalness = metal.from.value;
  else if (output.metalness !== undefined) base.metalness = output.metalness;
  if (output.emission) base.emission = output.emission;
  return base;
}
