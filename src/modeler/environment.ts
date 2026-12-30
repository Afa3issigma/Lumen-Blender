import * as T from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { defaults, type RenderOptions } from "./studioCore";
import type { Doc } from "./types";

export const presets = ["studio", "softbox", "sunset"];
export function setEnvironment(doc: Doc, o: Record<string, unknown>) {
  if (!o || typeof o !== "object" || Array.isArray(o)) throw Error("Supply environment settings.");
  const config = { ...defaults, ...doc.settings.studio };
  for (const [key, v] of Object.entries(o)) {
    if (key === "preset" && typeof v === "string" && presets.includes(v)) {
      config.preset = v;
      config.environment = "";
    } else if (key === "intensity" && typeof v === "number" && v >= 0 && v <= 20) config.power = v;
    else if (key === "rotation" && typeof v === "number" && Number.isFinite(v)) config.angle = v % 360;
    else if (key === "background" && typeof v === "boolean") config.sky = v;
    else if (key === "probe" && typeof v === "boolean") config.probe = v;
    else if (key === "quality" && typeof v === "string" && ["low", "balanced", "high"].includes(v))
      config.quality = v;
    else throw Error("Invalid environment setting: " + key);
  }
  doc.settings.studio = config;
}
export async function environment(c: RenderOptions) {
  const url = c.environment;
  if (url) {
    if (!url.startsWith("data:")) throw Error("Reload the HDR image from disk.");
    const response = await fetch(url);
    const data = await response.arrayBuffer();
    const header = new TextDecoder().decode(data.slice(0, 4096));
    const exr = new DataView(data).getUint32(0, true) === 20000630;
    const dims = header.match(/-Y\s+(\d+)\s+\+X\s+(\d+)/);
    if (!exr && (!dims || Number(dims[1]) * Number(dims[2]) > 16777216))
      throw Error("Use a Radiance HDR up to 16 megapixels.");
    const parsed = exr
      ? new (await import("three/examples/jsm/loaders/EXRLoader.js")).EXRLoader().parse(data)
      : new HDRLoader().parse(data);
    if ((parsed.width ?? 0) * (parsed.height ?? 0) > 16777216)
      throw Error("Use an environment up to 16 megapixels.");
    const map = new T.DataTexture(parsed.data, parsed.width, parsed.height, T.RGBAFormat, T.HalfFloatType);
    map.flipY = !exr;
    map.needsUpdate = true;
    map.minFilter = map.magFilter = T.LinearFilter;
    map.mapping = T.EquirectangularReflectionMapping;
    if (c.quality === "low" && map.image.width > 256) {
      const { width, height, data } = map.image;
      const h = Math.max(1, Math.round((256 * height) / width));
      const small = new Uint16Array(256 * h * 4);
      for (let y = 0; y < h; y++)
        for (let x = 0; x < 256; x++) {
          const i = 4 * (Math.floor((y * height) / h) * width + Math.floor((x * width) / 256));
          small.set(data!.subarray(i, i + 4), 4 * (y * 256 + x));
        }
      map.image = { width: 256, height: h, data: small };
    }
    return map;
  }

  const width = c.quality === "high" ? 1024 : c.quality === "low" ? 128 : 512,
    h = width / 2;
  const data = new Uint16Array(width * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < width; x++) {
      const u = x / width,
        v = y / h;
      const panel = (a: number, b: number, w: number, t: number) =>
        Math.exp(-(((u - a) / w) ** 8 + ((v - b) / t) ** 8));
      const soft = c.preset === "softbox",
        warm = c.preset === "sunset";
      const base = 0.065 + v * 0.4;
      const key = panel(0.22, 0.65, soft ? 0.09 : 0.04, soft ? 0.18 : 0.12) * (soft ? 4 : 8);
      const rim = panel(0.68, 0.55, 0.022, 0.21) * 3.5 + panel(0.47, 0.85, 0.12, 0.05) * 2;
      const t = base + key;
      const color = warm
        ? [1.4 * t + rim * 0.5, 0.61 * t + rim * 0.7, 0.25 * t + rim]
        : [t + rim * 0.72, t * 0.97 + rim * 0.88, t * 0.92 + rim];
      data.set([...color, 1].map(T.DataUtils.toHalfFloat), 4 * (y * width + x));
    }
  const map = new T.DataTexture(data, width, h, T.RGBAFormat, T.HalfFloatType);
  map.minFilter = map.magFilter = T.LinearFilter;
  map.mapping = T.EquirectangularReflectionMapping;
  map.needsUpdate = true;
  return map;
}
