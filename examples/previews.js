// Run on an existing model, such as Ripple.lumen.
lumen.environment({ preset: "softbox", intensity: 1.2, rotation: 45, background: false, quality: "balanced" });
lumen.renderViews({
  views: ["front", "rear", "left", "right", "top", "perspective"],
  width: 480,
  height: 480,
  antialias: true,
  background: "transparent",
  format: "png",
  contactSheet: true,
  turntable: 8,
  frame: 1,
});
