lumen.primitive("cube", "Satin", [3, 0, 0]);
lumen.select("$last", "edge", [
  [0, 1],
  [1, 2],
]);
lumen.bevel("$last", null, { width: 0.2, segments: 4, profile: 0.7 });
lumen.material("$last", { color: "#637d97", roughness: 0.4, metalness: 0.8 });
lumen.duplicate("$last", "Glow", [6, 0, 0]);
lumen.material("$last", { emission: "#ff8844", emissionIntensity: 3, metalness: 0 });
lumen.exportGLB();
