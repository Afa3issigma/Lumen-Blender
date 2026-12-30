import { Canvas, createCanvas, ImageData, Image, loadImage } from "@napi-rs/canvas";
import { Texture, TextureLoader } from "three";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { buildExportRoot, encodeGLTF, serializeDoc } from "../src/modeler/io";
import type { Doc } from "../src/modeler/types";

// Only the CLI process supplies browser adapters. QuickJS receives plain scene snapshots.
class Reader {
  result?: ArrayBuffer | string;
  onloadend?: () => void;
  async readAsArrayBuffer(blob: Blob) {
    this.result = await blob.arrayBuffer();
    this.onloadend?.();
  }
  async readAsDataURL(blob: Blob) {
    this.result = "data:" + blob.type + ";base64," + Buffer.from(await blob.arrayBuffer()).toString("base64");
    this.onloadend?.();
  }
}
class PackedTextures extends TextureLoader {
  override async loadAsync(url: string) {
    if (!/^data:image\/(png|jpeg|webp);base64,/i.test(url))
      throw Error("Pack textures as PNG, JPEG or WebP before terminal export.");
    const bytes = Buffer.from(url.slice(url.indexOf(",") + 1), "base64");
    if (
      !["89504e470d0a1a0a", "ffd8ff", "52494646"].some((sig) =>
        bytes.subarray(0, 8).toString("hex").startsWith(sig),
      )
    )
      throw Error("Invalid raster texture.");
    const image = await loadImage(bytes);
    const tex = new Texture(image as unknown as HTMLImageElement);
    tex.needsUpdate = true;
    return tex;
  }
}
export async function encode(doc: Doc, ext: string) {
  if (ext === ".lumen") return serializeDoc(doc);
  if (ext === ".obj") return new OBJExporter().parse(buildExportRoot(doc));
  if (![".glb", ".gltf"].includes(ext)) throw Error("Choose .lumen, .obj, .glb or .gltf output.");
  Object.assign(globalThis, {
    FileReader: Reader,
    HTMLCanvasElement: Canvas,
    HTMLImageElement: Image,
    ImageData,
    document: {
      createElement(name: string) {
        if (name !== "canvas") throw Error("Only canvas is supported.");
        return createCanvas(1, 1);
      },
    },
  });
  const blob = await encodeGLTF(doc, ext === ".glb", undefined, undefined, new PackedTextures());
  return Buffer.from(await blob.arrayBuffer());
}
