// Each lossy WebP contains one self-contained VP8 keyframe. Timestamp those
// frames independently of GPU speed, using millisecond WebM clusters.
const join = (...parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};
const numberBytes = (x: number) => {
  const a = [x & 255];
  while ((x = Math.floor(x / 256))) a.unshift(x & 255);
  return Uint8Array.from(a);
};
function element(id: number, ...data: (Uint8Array | number | string)[]) {
  const bytes = data.map((x) =>
    typeof x === "number" ? numberBytes(x) : typeof x === "string" ? new TextEncoder().encode(x) : x,
  );
  const length = bytes.reduce((n, b) => n + b.length, 0);
  if (length >= 0xfffffff) throw Error("Turntable exceeds WebM segment limit.");
  return join(numberBytes(id), numberBytes(length + 0x10000000), ...bytes);
}
export function webm(images: Uint8Array[], width: number, height: number, fps: number) {
  if (!Number.isFinite(fps) || fps < 1 || fps > 240) throw Error("Choose 1–240 fps.");
  const e = element;
  const header = e(
    0x1a45dfa3,
    e(0x4286, 1),
    e(0x42f7, 1),
    e(0x42f2, 4),
    e(0x42f3, 8),
    e(0x4282, "webm"),
    e(0x4287, 2),
    e(0x4285, 2),
  );
  const duration = new DataView(new ArrayBuffer(8));
  duration.setFloat64(0, (images.length * 1000) / fps);
  const info = e(
    0x1549a966,
    e(0x2ad7b1, 1000000),
    e(0x4d80, "Lumen"),
    e(0x5741, "Lumen"),
    e(0x4489, new Uint8Array(duration.buffer)),
  );
  const tracks = e(
    0x1654ae6b,
    e(
      0xae,
      e(0xd7, 1),
      e(0x73c5, 1),
      e(0x83, 1),
      e(0x86, "V_VP8"),
      e(0x23e383, Math.round(1e9 / fps)),
      e(0xe0, e(0xb0, width), e(0xba, height)),
    ),
  );
  const clusters = images.map((img, i) => {
    const view = new DataView(img.buffer, img.byteOffset, img.length);
    for (let j = 12; j + 8 <= img.length;) {
      const size = view.getUint32(j + 4, true);
      if (view.getUint32(j) === 0x56503820)
        return e(
          0x1f43b675,
          e(0xe7, Math.round((i * 1000) / fps)),
          e(0xa3, Uint8Array.of(129, 0, 0, 128), img.subarray(j + 8, j + 8 + size)),
        );
      j += 8 + size + (size % 2);
    }
    throw Error("This browser cannot encode VP8. Disable video to keep still images.");
  });
  return join(header, e(0x18538067, info, tracks, ...clusters));
}
