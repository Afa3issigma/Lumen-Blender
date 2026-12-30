// Run in a fresh Lumen project. Switch between Lift and Slide in Animation.
lumen.camera("@Camera", { position: [0, 1, 8], rotation: [0, 0, 0], fov: 40, focus: 8 });
lumen.light("@Sun", { lightColor: "#ffe2ba", lightIntensity: 3.5 });
for (const [name, apex] of [
  ["Lift", [0, 2, 0]],
  ["Slide", [2, 0, 0]],
]) {
  lumen.clip("@Cube", name);
  for (const [frame, position] of [
    [1, [0, 0, 0]],
    [25, apex],
    [49, [0, 0, 0]],
  ]) {
    lumen.move("@Cube", position);
    lumen.keyframe("@Cube", frame);
  }
}
