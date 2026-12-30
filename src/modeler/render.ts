import { withSweep } from "./presentation";
import { orbitShot } from "./precision";
import * as T from "three";
import { HDRLoader } from "three/examples/jsm/loaders/HDRLoader.js";
import { RectAreaLightUniformsLib } from "three/examples/jsm/lights/RectAreaLightUniformsLib.js";
import { zipSync } from "fflate";
import {setGroups,slotIds} from "./finishes";
import { materialFor } from "./io";
import { indexedGeometry } from "./interchange";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import { ancestors } from "./hierarchy";
import { bakeMaterial } from "./materials";
import { frameDoc, renderRange, type RenderOptions } from "./studioCore";
import { studioPass } from "./studioPass";
import type { Doc, SceneObject } from "./types";

function light(o: SceneObject, doc: Doc, c: RenderOptions) {
  const color = o.lightColor ?? "#ffffff",
    power = o.lightIntensity ?? 1;
  const l =
    o.light === "ambient"
      ? new T.AmbientLight(color, power)
      : o.light === "area"
        ? new T.RectAreaLight(color, power, 1.6, 1.6)
        : o.light === "point"
          ? new T.PointLight(color, power, o.lightDistance ?? 12, o.lightDecay ?? 2)
          : o.light === "spot"
            ? new T.SpotLight(color, power, o.lightDistance ?? 16, o.lightAngle ?? 0.7, 0.4, o.lightDecay ?? 2)
            : new T.DirectionalLight(color, power);
  new T.Matrix4().fromArray(objectMatrixElements(o, doc)).decompose(l.position, l.quaternion, l.scale);
  if (l instanceof T.SpotLight) {
    l.target.position.set(0, -1, 0).applyQuaternion(l.quaternion).add(l.position);
    l.target.updateMatrixWorld();
  }
  if ("shadow" in l && l.shadow) {
    l.castShadow = c.shadows;
    l.shadow.mapSize.set(1024, 1024);
    l.shadow.normalBias = 0.016;
    if (l instanceof T.DirectionalLight) Object.assign(l.shadow.camera, { left: -10, right: 10, top: 10, bottom: -10 });
  }
  return l;
}
async function environment(url: string) {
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
    if ((parsed.width ?? 0) * (parsed.height ?? 0) > 16777216) throw Error("Use an environment up to 16 megapixels.");
    const map = new T.DataTexture(parsed.data, parsed.width, parsed.height, T.RGBAFormat, T.HalfFloatType);
    map.flipY = !exr;
    map.needsUpdate = true;
    map.minFilter = map.magFilter = T.LinearFilter;
    map.mapping = T.EquirectangularReflectionMapping;
    return map;
  }
  const data = new Uint16Array(128 * 64 * 4);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 128; x++) {
      const v = y / 64,
        t = 0.09 + 0.5 * v + 3 * Math.exp(-((x - 32) ** 2 + (y - 46) ** 2) / 80);
      data.set([t * 0.94, t, t * 1.1, 1].map(T.DataUtils.toHalfFloat), (y * 128 + x) * 4);
    }
  const map = new T.DataTexture(data, 128, 64, T.RGBAFormat, T.HalfFloatType);
  map.mapping = T.EquirectangularReflectionMapping;
  map.needsUpdate = true;
  return map;
}

export async function renderJob(
  doc: Doc,
  c: RenderOptions,
  start: number,
  end: number,
  signal: AbortSignal,
  report: (s: string) => void,
) {
  const frames = renderRange(c, start, end);
  const out = document.createElement("canvas");
  out.width = c.width;
  out.height = c.height;
  const ctx = out.getContext("2d")!;
  const tone =
    c.tone === "ACES"
      ? T.ACESFilmicToneMapping
      : c.tone === "AgX"
        ? T.AgXToneMapping
        : c.tone === "Reinhard"
          ? T.ReinhardToneMapping
          : T.LinearToneMapping;
  const cameraObj = doc.objects.find((o) => o.kind === "camera" && (!c.camera || o.id === c.camera));
  if (!cameraObj) throw Error("Choose an existing scene camera.");
  if (c.sweep) {
    if (c.turntable) throw Error("Disable the fixed Studio sweep for a turntable.");
    doc = withSweep(doc, c, cameraObj, start);
  }
  const files: Record<string, Uint8Array> = {};
  let total = 0,
    warning = "";
  const materials = new Map<string, T.MeshPhysicalMaterial>(),
    textures = new Map<string, T.Texture>();
  const loader = new T.TextureLoader();
  const scene = new T.Scene();
  let renderer: T.WebGLRenderer | undefined, pass: ReturnType<typeof studioPass> | undefined;
  const geometry = new Map<string, T.BufferGeometry>();
  const dynamic = new Set<string>();
  let lights: T.Light[] = [];
  try {
    report("Preparing lighting…");
    scene.environment = await environment(c.environment);
    scene.environmentIntensity = c.power;
    scene.environmentRotation.y = scene.backgroundRotation.y = (c.angle * Math.PI) / 180;
    scene.background = c.transparent ? null : c.sky ? scene.environment : new T.Color(c.background);
    scene.backgroundIntensity = c.power;
    const aspect = c.width / c.height;
    const cam = c.orthographic
      ? new T.OrthographicCamera((-aspect * c.span) / 2, (aspect * c.span) / 2, c.span / 2, -c.span / 2, 0.01, 10000)
      : new T.PerspectiveCamera(cameraObj.fov ?? 45, aspect, 0.01, 10000);
    const byId = new Map(doc.objects.map((o) => [o.id, o]));
    const visible = doc.objects.filter((o) => o.visible && !ancestors(o, byId).some((p) => !p.visible));
    for (const o of visible)
      if (o.geometryId) for(const id of slotIds(o)){
        signal.throwIfAborted();
        if (materials.has(id)) continue;
        const m = materialFor(doc, {...o,materialId:id}) as T.MeshPhysicalMaterial;
        materials.set(id, m);
        m.side = T.DoubleSide;

        const src = doc.materials.find((x) => x.id === id) ?? doc.materials[0];
        if (!src) continue;
        const image = src.useNodes ? bakeMaterial(src).mapCanvas : undefined;
        const maps = {
          map: image?.toDataURL() ?? src.mapUrl,
          normalMap: src.normalUrl,
          metalnessMap: src.metalnessUrl,
          roughnessMap: src.roughnessUrl,
          emissiveMap: src.emissionUrl,
        };
        for (const k of Object.keys(maps) as (keyof typeof maps)[]) {
          const url = maps[k];
          if (!url) continue;
          if (!/^(data:image\/|blob:)/.test(url)) throw Error("Relink the texture for " + src.name);
          const color = k === "map" || k === "emissiveMap",
            key = String(color) + url;
          if (!textures.has(key)) {
            const tex = await loader.loadAsync(url);
            tex.wrapS = tex.wrapT = T.RepeatWrapping;
            tex.colorSpace = color ? T.SRGBColorSpace : T.NoColorSpace;
            textures.set(key, tex);
          }
          m[k] = textures.get(key)!;
        }
      }
    for (const frame of frames) {
      const samples = c.path ? 1 : c.shutter;
      for (let i = 0; i < samples; i++) {
        signal.throwIfAborted();
        report("Frame " + frame + " / " + end + (samples > 1 ? " · " + (i + 1) + "/" + samples : ""));
        const time = frame + (i + 0.5) / samples - 0.5,
          world = frameDoc(doc, time);
        scene.clear();
        for (const l of lights)
          if (l instanceof T.DirectionalLight || l instanceof T.PointLight || l instanceof T.SpotLight)
            l.shadow.dispose();
        lights = [];
        for (const key of dynamic) {
          geometry.get(key)?.dispose();
          geometry.delete(key);
        }
        dynamic.clear();
        const objects = new Map(world.objects.map((o) => [o.id, o]));
        const shot = objects.get(cameraObj.id)!;
        new T.Matrix4()
          .fromArray(objectMatrixElements(shot, world))
          .decompose(cam.position, cam.quaternion, new T.Vector3());
        if (c.turntable) orbitShot(cam, doc.cursor, (time - start) / frames.length);
        cam.updateMatrixWorld();
        const batches = new Map<T.BufferGeometry, Map<T.Material, T.Matrix4[]>>();
        for (const original of visible) {
          const o = objects.get(original.id)!;
          if (o.kind === "light") {
            const l = light(o, world, c);
            lights.push(l);
            scene.add(l);
            continue;
          }
          if (!o.geometryId) continue;
          const animated =
            o.skin || o.jointBinding || o.cache || o.shapes?.length || o.modifiers.some((m) => m.targetId);
          const key =
            (animated || o.faceMaterials || o.modifiers.length ? "o" + o.id : "g" + o.geometryId) + "/" + o.smooth + "/" + o.normalWeight;
          if (!geometry.has(key)) {
            const mesh = evaluateMesh(o, world, { frame: time });
            if (!mesh.faces.length) continue;
            const geometryForObject=indexedGeometry(mesh,o.smooth)
            setGroups(geometryForObject,mesh,o)
            geometry.set(key, geometryForObject);
            if (animated) dynamic.add(key);
          }
          const geo = geometry.get(key)!,
            mat = materials.get(o.materialId ?? "")!;
          if(o.faceMaterials){
            const part=new T.Mesh(geo,slotIds(o).map(id=>materials.get(id)!))
            part.matrixAutoUpdate=false
            part.matrix.fromArray(objectMatrixElements(o,world))
            part.castShadow=part.receiveShadow=true
            scene.add(part)
            continue
          }
          if (!batches.has(geo)) batches.set(geo, new Map());
          const group = batches.get(geo)!;
          if (!group.has(mat)) group.set(mat, []);
          group.get(mat)!.push(new T.Matrix4().fromArray(objectMatrixElements(o, world)));
        }
        for (const [geo, group] of batches)
          for (const [mat, transforms] of group) {
            if (!c.path && transforms.length > 1 && !mat.transparent && transforms.every((m) => m.determinant() > 0)) {
              const inst = new T.InstancedMesh(geo, mat, transforms.length);
              transforms.forEach((m, j) => inst.setMatrixAt(j, m));
              inst.castShadow = inst.receiveShadow = true;
              scene.add(inst);
            } else
              for (const matrix of transforms) {
                const mesh = new T.Mesh(geo, mat);
                mesh.matrixAutoUpdate = false;
                mesh.matrix.copy(matrix);
                mesh.castShadow = mesh.receiveShadow = true;
                scene.add(mesh);
              }
          }
        scene.updateMatrixWorld(true);
        if (c.path) {
          try {
            const gpu = (
              navigator as Navigator & {
                gpu?: {
                  requestAdapter: () => Promise<{
                    info?: { isFallbackAdapter?: boolean; architecture?: string; description?: string };
                  } | null>;
                };
              }
            ).gpu;
            const adapter = await gpu?.requestAdapter();
            if (
              !adapter ||
              adapter.info?.isFallbackAdapter ||
              /swiftshader|llvmpipe|software/i.test([adapter.info?.architecture, adapter.info?.description].join(" "))
            )
              throw Error("Hardware WebGPU unavailable.");
            await (await import("./trace")).trace(scene, cam, c, tone, ctx, signal, report);
          } catch (err) {
            signal.throwIfAborted();
            warning = "WebGL fallback · " + String(err);
          }
        }
        if (!c.path || warning) {
          if (!renderer) {
            RectAreaLightUniformsLib.init();
            renderer = new T.WebGLRenderer({ alpha: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
            renderer.debug.onShaderError = () => {
              throw Error("Studio shader unavailable on this device.");
            };
            renderer.setSize(c.width, c.height, false);
            renderer.toneMapping = tone;
            renderer.toneMappingExposure = c.exposure;
            renderer.shadowMap.enabled = c.shadows;
            renderer.shadowMap.type = T.PCFShadowMap;
            pass = studioPass(renderer, c);
          }
          pass!.render(scene, cam, shot.focus ?? 8, shot.aperture ?? 0);
          if (!i) ctx.clearRect(0, 0, c.width, c.height);
          ctx.globalCompositeOperation = "lighter";
          ctx.globalAlpha = 1 / samples;
          ctx.drawImage(renderer.domElement, 0, 0);
        }
        scene.traverse((x) => {
          if (x instanceof T.InstancedMesh) x.dispose();
        });
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
      const blob = await new Promise<Blob | null>((resolve) => out.toBlob(resolve, "image/png"));
      if (!blob) throw Error("PNG encoding failed.");
      signal.throwIfAborted();
      if (frames.length === 1) return { blob, warning };
      total += blob.size;
      if (total > 256 * 1024 * 1024) throw Error("Sequence exceeds 256 MB. Choose a shorter range.");
      files["frame-" + String(frame).padStart(6, "0") + ".png"] = new Uint8Array(await blob.arrayBuffer());
    }
    return { blob: new Blob([zipSync(files, { level: 0 }) as BlobPart], { type: "application/zip" }), warning };
  } finally {
    for (const l of lights)
      if (l instanceof T.DirectionalLight || l instanceof T.PointLight || l instanceof T.SpotLight) l.shadow.dispose();
    geometry.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    textures.forEach((t) => t.dispose());
    scene.environment?.dispose();
    pass?.dispose();
    renderer?.dispose();
    renderer?.forceContextLoss();
  }
}
