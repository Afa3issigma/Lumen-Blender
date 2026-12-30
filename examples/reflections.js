// Default scene. Rotate the hidden softbox map to inspect highlight movement.
lumen.delete("@Cube");
const finishes = [
  { roughness: 0.92 },
  { metalness: 1, roughness: 0.14 },
  { clearcoat: 1, clearcoatRoughness: 0.04, roughness: 0.65 },
  { transmission: 0.96, thickness: 1.2, roughness: 0.06, ior: 1.48 },
];
finishes.forEach((finish, i) => {
  lumen.primitive("sphere", ["Matte", "Metal", "Coated", "Glass"][i], [(i - 1.5) * 2.25, 0, 0]);
  lumen.material("$last", { color: i === 3 ? "#d6f6ff" : "#dc8955", ...finish });
});
lumen.environment({ preset: "softbox", intensity: 1.25, rotation: 0, quality: "balanced", background: false });
lumen.renderViews({ views: ["front"], width: 768, height: 240, background: "#242833", contactSheet: false });
