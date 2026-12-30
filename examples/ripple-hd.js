// Ripple HD · a tapered flask, a bent brass handle and a rising stopper.
// Start from Lumen's default scene. All three surfaces become editable meshes.
lumen.delete("@Cube");
function ring(y, radius, offset, resolution, reverse = false) {
  const k = radius * 0.55228475;
  const points = Array.from({ length: 4 }, (_, i) => {
    const a = ((reverse ? -1 : 1) * i * Math.PI) / 2;
    const x = Math.cos(a),
      z = Math.sin(a);
    const handle = (t) => [offset + radius * x - z * t, y, (radius * z + x * t) * 0.8];
    return { point: handle(0), in: handle(reverse ? k : -k), out: handle(reverse ? -k : k) };
  });
  return lumen.curve({ closed: true, points, resolution });
}
// Additional rings give the reducer a continuous curved surface to simplify.
const shell = Array.from({ length: 33 }, (_, i) => {
  const t = i / 32;
  const radius = 0.84 + 0.18 * Math.sin(t * Math.PI * 0.8) - 0.48 * Math.pow(t, 9);
  return ring(2 * t - 1, radius, 0.2 * t * t, 64);
});
lumen.loft(shell, {
  name: "Ripple",
  smooth: true,
  capped: true,
  generateUVs: true,
});
lumen.material("$last", { roughness: 0.28, clearcoat: 0.6 });
lumen.texture(
  "$last",
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAAXNSR0IArs4c6QAAAARzQklUCAgICHwIZIgAAAAsSURBVDiNY0ycMuk/AwMDw/5DhxmwAUc7WwZ88kxYRUkAowaMGjBqwGAxAABVegfq3706pgAAAABJRU5ErkJggg==",
);
const path = lumen.curve({
  type: "bezier",
  points: [
    [0.95, 0.56, 0],
    [2.15, 0.85, 0.2],
    [2, -0.88, 0.12],
    [0.8, -0.65, 0],
  ],
  resolution: 64,
});
const section = lumen.curve({
  points: [
    [-0.08, -0.055, 0],
    [0.08, -0.055, 0],
    [0.08, 0.055, 0],
    [-0.08, 0.055, 0],
  ],
  closed: true,
  resolution: 12,
});
lumen.sweep(section, path, { name: "Brass handle", twist: 0.65, capped: true });
lumen.material("$last", { color: "#e2a858", metalness: 0.8, roughness: 0.24 });
lumen.loft([ring(0, 0.46, 0, 24), ring(0.22, 0.4, 0, 24)], {
  name: "Stopper",
  position: [0.2, 1, 0],
  capped: true,
});
lumen.material("$last", { color: "#e3d5bf", roughness: 0.4 });
lumen.keyframe("$last", 1);
lumen.move("$last", [0.2, 1.6, 0]);
lumen.keyframe("$last", 36);
lumen.move("$last", [0.2, 1, 0]);

lumen.environment({ preset: "softbox", intensity: 1.2, rotation: 45, background: false });
