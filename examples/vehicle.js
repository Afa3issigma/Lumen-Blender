// Start in the default scene. Use the starter cube as the body.
// A unit-scale parent lets the wheels rotate without being stretched.
const body = lumen.object("Cube");
lumen.rename(body, "Body");
lumen.scale(body, [0.88, 0.22, 1.75]);
lumen.color(body, "#237fce");
const car = lumen.group([body], "Car", false);
lumen.clip(car, "Drive");
lumen.move(car, [0, 0.63, -1.5]);
lumen.keyframe(car, 1, "linear");
lumen.move(car, [0, 0.63, 1.5]);
lumen.keyframe(car, 49);
function part(type, name, p, size, color, parent = car) {
  const id = lumen.primitive(type, name, p);
  lumen.scale(id, size);
  lumen.parent(id, parent, false);
  lumen.color(id, color);
  return id;
}
part("cube", "Cabin", [0, 0.45, -0.12], [0.69, 0.26, 0.82], "#2a3a50");
for (const x of [-1, 1])
  for (const z of [-0.65, 0.65]) {
    const name = "Wheel " + x + " " + z;
    const tyre = part("cylinder", name + " tyre", [0, 0, 0], [0.39, 0.14, 0.39], "#262930");
    lumen.rotate(tyre, [0, 0, Math.PI / 2]);
    const wheel = lumen.group([tyre], name, false);
    lumen.parent(wheel, car, false);
    lumen.move(wheel, [x * 0.9, -0.24, z * 1.76]);
    part("cube", name + " spoke", [x * 0.15, 0, 0], [0.02, 0.24, 0.04], "#cccccc", wheel);
    lumen.clip(wheel, "Drive");
    for (let f = 1; f <= 49; f += 2) {
      const t = (f - 1) / 48;
      lumen.rotate(wheel, [(t * 3) / 0.39, z > 0 ? 0.35 * Math.sin(t * Math.PI) : 0, 0]);
      lumen.keyframe(wheel, f, "linear");
    }
  }
const wing = part("cube", "Spoiler", [0, 0.31, -1.56], [0.94, 0.045, 0.18], "#262930");
lumen.clip(wing, "Drive");
lumen.keyframe(wing, 1);
lumen.move(wing, [0, 0.59, -1.56]);
lumen.rotate(wing, [-0.35, 0, 0]);
lumen.keyframe(wing, 49);
lumen.clips(car, "preview", "Drive", { play: true });
