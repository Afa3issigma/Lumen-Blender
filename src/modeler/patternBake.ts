import { zlibSync, strToU8 } from "fflate";
import { patternPixels } from "./materials";
import { assignTexture } from "./scriptAssets";
import type { Doc, SceneObject } from "./types";

// Pure PNG encoding keeps material baking available in QuickJS's host worker and Node.
function word(n: number) {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}
function chunk(tag: string, payload: Uint8Array) {
  const bytes = [...strToU8(tag), ...payload];
  let crc = -1;
  for (const b of bytes) {
    crc ^= b;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return [...word(payload.length), ...bytes, ...word(~crc)];
}
export function bakePattern(doc: Doc, o: SceneObject) {
  const m = doc.materials.find((x) => x.id === o.materialId);
  const out = m?.nodes.find((n) => n.type === "output");
  const link = m?.links.find((l) => l.to === out?.id && l.input === "color");
  const input = m?.nodes.find((n) => n.id === link?.from);
  if (!m?.useNodes || !input || !["gradient", "checker", "noise", "wave", "rings"].includes(input.type))
    throw Error("Connect one procedural pattern to the material color first.");
  const rgba = patternPixels(input),
    rows = new Uint8Array(128 * 513);
  for (let i = 0; i < 128; i++) rows.set(rgba.subarray(i * 512, (i + 1) * 512), i * 513 + 1);
  const png = [
    137,
    80,
    78,
    71,
    13,
    10,
    26,
    10,
    ...chunk("IHDR", Uint8Array.of(...word(128), ...word(128), 8, 6, 0, 0, 0)),
    ...chunk("IDAT", zlibSync(rows)),
    ...chunk("IEND", new Uint8Array()),
  ];
  assignTexture(doc, o, "data:image/png;base64," + btoa(png.map((b) => String.fromCharCode(b)).join("")));
  doc.materials.at(-1)!.name = m.name + " baked";
}
