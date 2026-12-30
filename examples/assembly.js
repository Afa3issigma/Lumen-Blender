// Work in a fresh scene. Each @name must be unique.
lumen.primitive("cube", "Enclosure", [3, 0, 0]);
lumen.material("$last", { color: "#19394a", roughness: 0.27, metalness: 0.65 });
lumen.finish("$last", [0, 2], { color: "#ff892b", clearcoat: 1, clearcoatRoughness: 0.16 });
lumen.primitive("cube", "Bracket", [6, 0, 0]);
lumen.modifier("$last", "add", "bevel", { amount: 0.12, segments: 3 });
lumen.group(["@Enclosure", "@Bracket"], "Housing", true);
lumen.pivot([3, 0, 0]);
lumen.exportGLB();
