import {webm} from "./turntable"
import { Matrix4, PerspectiveCamera, OrthographicCamera, Vector3 } from "three";
import { zipSync } from "fflate";
import { objectMatrixElements } from "./evaluate";
import { subject } from "./presentation";
import { defaults, frameDoc, useLOD } from "./studioCore";
import type { Doc, Vec3 } from "./types";
import { renderJob } from "./render";

export type Views = {
  views?: string[];
  width?: number;
  height?: number;
  background?: string;
  format?: "png" | "jpeg" | "webp";
  antialias?: boolean;
  contactSheet?: boolean;
  turntable?: number;
  frame?: number;
  selection?: string[];
  sequence?: [number,number];
  video?: boolean;
  compareLOD?: string;
};
const axes: Record<string, Vec3> = {
  front: [0, 0, 1],
  rear: [0, 0, -1],
  left: [-1, 0, 0],
  right: [1, 0, 0],
  top: [0, 1, 0],
  bottom: [0, -1, 0],
  perspective: [1, 0.6, 1.45],
};
export function planViews(doc: Doc, opts: Views) {
  const {
    views = ["front", "rear", "left", "right", "top", "perspective"],
    width = 640,
    height = 480,
    frame = 1,
    turntable = 0,
    format = "png",
    antialias = true,
    contactSheet = true,
  } = opts;
  const config = { ...defaults, ...doc.settings.studio };
  const bg = opts.background ?? (config.transparent ? "transparent" : config.background);
  if (
    ![width, height, frame, turntable].every(Number.isInteger) ||
    frame < 1 ||
    turntable < 0 ||
    turntable > 120 ||
    width < 32 ||
    height < 32 ||
    width > 4096 ||
    height > 4096 ||
    typeof antialias !== "boolean" ||
    typeof contactSheet !== "boolean"
  )
    throw Error("Choose 32–4096 pixel dimensions, a positive frame and 0–120 turntable frames.");
  if (
    !Array.isArray(views) ||
    views.length > 12 ||
    (!views.length && !turntable) ||
    !views.every((v) => typeof v === "string")
  )
    throw Error("Choose up to twelve views or a turntable.");
  if (
    !["png", "jpeg", "webp"].includes(format) ||
    typeof bg !== "string" ||
    !(bg === "transparent" || /^#[a-f0-9]{6}$/i.test(bg))
  )
    throw Error("Choose PNG, JPEG or WebP and a #RRGGBB or transparent background.");
  const scale = antialias ? 2 : 1;
  if (width * height * scale * scale > 16777216 || width * height * (views.length + turntable) > 128000000)
    throw Error("Reduce preview size or frame count.");
  if (opts.selection && (!Array.isArray(opts.selection) || !opts.selection.length))
    throw Error("Select a visible mesh.");
  const { center, radius, size } = subject(doc, frame, opts.selection);
  const aspect = width / height;
  const half = Math.max(
    0.001,
    ...views.map((v) => {
      const side = v === "left" || v === "right",
        vertical = v === "top" || v === "bottom";
      return 0.54 * Math.max((side ? size.z : size.x) / aspect, vertical ? size.z : size.y);
    }),
  );
  const world = frameDoc(doc, frame);
  function camera(view: string, orbit?: number) {
    if (view.startsWith("@")) {
      const matches = world.objects.filter((o) => o.kind === "camera" && o.name === view.slice(1));
      if (matches.length !== 1) throw Error("Choose one named camera: " + view);
      const cam = new PerspectiveCamera(matches[0].fov ?? 45, aspect, 0.01, 10000);
      new Matrix4()
        .fromArray(objectMatrixElements(matches[0], world))
        .decompose(cam.position, cam.quaternion, new Vector3());
      cam.updateMatrixWorld();
      return cam;
    }
    if (!Object.hasOwn(axes, view)) throw Error("Unknown view " + view + ". Prefix a camera name with @.");
    const dir =
      orbit === undefined ? new Vector3(...axes[view]) : new Vector3(Math.sin(orbit), 0.28, Math.cos(orbit));
    const distance = (radius * 1.08) / Math.sin(Math.atan(Math.tan(Math.PI / 10) * Math.min(1, aspect)));
    const cam =
      view === "perspective"
        ? new PerspectiveCamera(36, aspect, 0.001 * radius, distance + radius * 1000)
        : new OrthographicCamera(
            -half * aspect,
            half * aspect,
            half,
            -half,
            0.001 * radius,
            distance + radius * 1000,
          );
    if (view === "top" || view === "bottom") cam.up.set(0, 0, view === "top" ? -1 : 1);
    cam.position.copy(center).add(dir.setLength(distance));
    cam.lookAt(center);
    cam.updateMatrixWorld();
    return cam;
  }
  const cameras = views.map((v) => camera(v));
  for (let i = 0; i < turntable; i++) cameras.push(camera("perspective", (i * Math.PI * 2) / turntable));
  return {
    views,
    cameras,
    width,
    height,
    format,
    contactSheet,
    frame,
    config: {
      ...config,
      width: width * scale,
      height: height * scale,
      background: bg === "transparent" ? config.background : bg,
      transparent: bg === "transparent",
      sky: opts.background === undefined && config.sky,
      shutter: 1,
      sweep: false,
      path: false,
      turntable: false,
      dof: false,
    },
  };
}

export async function compareLevels(doc: Doc, id: string, signal: AbortSignal, report: (s: string) => void) {
  const copy = structuredClone(doc);
  const source = copy.objects.find((o) => o.id === id);
  const variants = copy.objects.filter((o) => o.metadata?.lumenLODSource === id);
  if (!source || !variants.length) throw Error("Choose a mesh with generated levels.");
  const count = variants.length + 1;
  if (count > 9) throw Error("Compare up to eight reduced levels at once.");
  const canvas = document.createElement("canvas"),
    w = 400,
    h = 360;
  canvas.width = w * count;
  canvas.height = h + 42;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#202123";
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "#f8c080";
  ctx.font = "bold 15px sans-serif";
  ctx.textAlign = "center";
  useLOD(copy, source, 0);
  const { cameras, config } = planViews(copy, {
    width: w,
    height: h,
    selection: [id],
    views: ["perspective"],
    background: "#30343b",
    antialias: true,
  });
  for (const [i, obj] of [source, ...variants].entries()) {
    signal.throwIfAborted();
    report("Comparing level " + (i + 1) + " / " + count);
    const index = i ? Number(obj.metadata!.lumenLevel) : 0;
    useLOD(copy, source, index);
    const n = i ? copy.geometries[obj.geometryId!].mesh.faces.length : Number(variants[0].metadata!.lumenBefore);
    ctx.fillText(
      (i ? "LOD " + index : "Original") + " · " + n.toLocaleString("en-US") + " triangles",
      w * (i + 0.5),
      h + 26,
    );
    await renderJob(copy, config, 1, 1, signal, () => {}, {
      cameras,
      async capture(el) {
        ctx.drawImage(el, i * w, 0, w, h);
      },
    });
  }
  return await new Promise<Blob>((ok, fail) =>
    canvas.toBlob((blob) => (blob ? ok(blob) : fail(Error("Comparison encoding failed.")))),
  );
}

export async function renderViews(doc: Doc, opts: Views, signal: AbortSignal, report: (s: string) => void) {
  if(opts.sequence){
    const [start,end]=opts.sequence
    if(end<=start||opts.video)throw Error("Use an increasing frame range for PNG sequences. Use turntable for video.")
    const {config}=planViews(doc,{...opts,frame:start,views:["front"],antialias:false})
    const {blob,warning}=await renderJob(doc,config,start,end,signal,report)
    if(warning)report(warning)
    return new Uint8Array(await blob.arrayBuffer())
  }
  if (opts.compareLOD) {
    const image = await compareLevels(doc, opts.compareLOD, signal, report);
    return zipSync({ "comparison.png": new Uint8Array(await image.arrayBuffer()) }, { level: 0 });
  }
  const { views, cameras, width, height, format, contactSheet, config, frame } = planViews(doc, opts);
  if(opts.video&&(!opts.turntable||opts.turntable<2||format!=="webp"||config.transparent))
    throw Error("Video requires format webp, opaque background and 2–120 turntable frames.")
  const files: Record<string, Uint8Array> = {};
  const canvas = (w: number, h: number) => {
    const el = document.createElement("canvas");
    el.width = w;
    el.height = h;
    const context = el.getContext("2d");
    if (!context) throw Error("Canvas 2D unavailable.");
    context.imageSmoothingQuality = "high";
    return context;
  };
  const ctx = canvas(width, height);
  const cols = Math.min(3, views.length);
  const sheet = contactSheet && cols ? canvas(width * cols, height * Math.ceil(views.length / cols)) : undefined;
  let bytes = 0;
  async function save(name: string, c: HTMLCanvasElement) {
    const blob = await new Promise<Blob | null>((ok) => c.toBlob(ok, "image/" + format, 0.93));
    if (!blob || blob.type !== "image/" + format) throw Error("Image encoder unavailable for " + format);
    bytes += blob.size;
    if (bytes > 128 * 1024 * 1024) throw Error("Preview archive exceeds 128 MiB.");
    files[name + "." + (format === "jpeg" ? "jpg" : format)] = new Uint8Array(await blob.arrayBuffer());
  }
  await renderJob(doc, config, frame, frame, signal, () => {}, {
    cameras,
    async capture(source, i) {
      report("Preview " + (i + 1) + " / " + cameras.length);
      signal.throwIfAborted();
      ctx.clearRect(0, 0, width, height);
      if (format === "jpeg") {
        ctx.fillStyle = config.background;
        ctx.fillRect(0, 0, width, height);
      }
      ctx.drawImage(source, 0, 0, width, height);
      if (i < views.length) sheet?.drawImage(ctx.canvas, (i % cols) * width, Math.floor(i / cols) * height);
      const name =
        i < views.length
          ? String(i + 1).padStart(2, "0") + "-" + views[i].replace(/[^a-zA-Z0-9_-]/g, "_").slice(0, 70)
          : "orbit-" + String(i - views.length + 1).padStart(3, "0");
      await save(name, ctx.canvas);
    },
  });
  if (sheet) await save("contact-sheet", sheet.canvas);
  signal.throwIfAborted();
  if(opts.video){
    if(bytes>48*1024*1024)throw Error("Reduce turntable frames or size for WebM.")
    files["turntable.webm"]=webm(Object.keys(files).filter(k=>k.startsWith("orbit-")).map(k=>files[k]),width,height,doc.settings.fps)
  }
  return zipSync(files, { level: 0 });
}
