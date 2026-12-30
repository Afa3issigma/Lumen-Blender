// Run once in a fresh project. Build a two-material pedestal.
lumen.createFolder("Display");
lumen.createFolder("Parts", "@Display");
lumen.primitive("cube", "Foot", [3, 0.15, 0]);
lumen.scale("$last", [1, 0.15, 1]);
lumen.color("$last", "#344154");
lumen.primitive("cube", "Column", [3, 1.3, 0]);
lumen.scale("$last", [0.45, 1, 0.45]);
lumen.color("$last", "#db963e");
lumen.moveToFolder(["@Foot", "@Column"], "$lastFolder");
lumen.mergeMeshes(["@Column", "@Foot"], "@Foot");
lumen.rename("$last", "Pedestal");
lumen.renameFolder("$lastFolder", "Pedestals");
