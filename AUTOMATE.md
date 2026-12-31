# Lumen Automate

Open **File → Automate**. Type `lumen.` to see completions. Run the example to create six editable cubes. **Edit → Undo** reverses the entire run. Save a named macro to reuse it in this browser. A script only executes when you choose **Run script**.

## Example

```js
for (const o of lumen.objects) {
  if (!o.selected || !o.vertices) continue;
  const points = o.vertices.map((value, i) => i % 3 === 1 ? value * 2 : value);
  lumen.vertices(o.id, points);
  lumen.rename(o.id, o.name + " tall");
  console.log(o.name);
}
lumen.mesh("Ramp", [0,0,0, 2,0,0, 2,1,0], [[0,1,2]], [0,0,0]);
lumen.primitive("sphere", "Marker", [2,1,0]);
```

## Generating and animating a mesh

Import or export a JavaScript file in Automate to share a macro with the batch runner. Review imported code before pressing **Run script**. Use `"$last"` to address the most recent object created in the same run.

```js
lumen.generate("vessel", "Vase", { count: 36, detail: 7 }, [0, 0, 0]);
lumen.color("$last", "#88bbcc");
lumen.keyframe("$last", 1);
lumen.move("$last", [0, 2, 0]);
lumen.keyframe("$last", 25);
```

Recipes accept optional numeric overrides for `width`, `height`, `detail`, `count` and `seed`. Use positive dimensions, detail from 1 to 16 and a whole count from 3 to 64 (32 maximum for skylines). Omit position to use the cursor. Convert the recipe to a mesh before editing its generated vertices.

## Selected edges and finishes in 2.1

Import [finishes.js](examples/finishes.js) in Automate and press **Run script**. Choose **Download scene GLB** for the visible meshes in the completed scene. The button uses a snapshot of the successful run. Undo removes both objects in one step. A saved download is independent of undo.

```js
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
```

Use zero-based vertex pairs for edges. Pass an explicit array to `bevel` or use `null` after `select` in the same run. Width measures local distance along adjacent edges. It must be positive and below half the shortest edge touching either endpoint. Each endpoint needs three consistently wound faces meeting at a solid corner, with up to three selected edges. Use 1–16 segments and profile 0–1. One segment gives a straight chamfer. The defaults are 0.1, 3 and 0.5. Existing face UVs are interpolated. Each new strip has its own unit UV rectangle, so repack before baking.

```js
lumen.primitive("cube", "Raised block", [0, 3, 0]);
lumen.select("$last", "face", [2]);
lumen.extrude("$last", null, 0.5);
lumen.subdivide("$last");
lumen.select("$last", "vert", [0, 1]);
```

A final selection opens in Edit mode. Geometry commands clear consumed selections. Use unbound base meshes without simulation caches, shape keys, generators or sculpt detail. Extrusion and subdivision reject UVs, seams and masks to avoid losing them. Script edits to linked meshes create independent geometry.

`material` assigns an independent copy of the current surface. Colors use #RRGGBB. Roughness, metalness, opacity, transmission, clearcoat and iridescence accept 0–1. IOR accepts 1–2.333. Use `emission` with `emissionIntensity` (0–10000). Disable material nodes first. Assigning a second finish to a duplicate leaves the first object's finish intact.

## API

`lumen.objects` is a snapshot. Each entry exposes `id`, `name`, `kind`, `position`, `rotation`, `scale`, `selected` and optional base mesh `faces` and flat XYZ `vertices`. Positions are local to the parent. Queued changes do not update this snapshot. Editing a linked mesh through `vertices` creates an independent mesh.

| Call | Purpose |
| --- | --- |
| `material(id, settings)` | Set surface properties using the fields above |
| `select(id, kind, indices)` | Select vertices, edges or faces using the kind `vert`, `edge` or `face` |
| `bevel(id, edges, options)` | Bevel the supplied pairs or the current script edge selection |
| `extrude(id, faces, distance)` | Extrude a list of face indices or the current script face selection |
| `subdivide(id)` | Apply one Catmull-Clark pass |
| `duplicate(id, name, position)` | Copy a mesh with independent geometry, optionally setting local position. The copy becomes `$last` |
| `exportGLB()` | Request a browser download button for the final scene. Batch output follows the CLI arguments |
| `generate(kind, name, parameters, position)` | Create a terrain, skyline, vessel or spiral recipe using the lowercase kind |
| `color(id, hex)` | Assign a new mesh material using a six-digit #RRGGBB color |
| `clip(id, name)` | Save the current action and start an empty, uniquely named clip on this object. Use the same name on other objects for synchronized export. |
| `camera(id, settings)` | Update an existing camera with position, rotation in radians, fov in degrees, focus or aperture. |
| `light(id, settings)` | Update an existing light with position, rotation, light (point, spot, area, ambient or directional), lightColor (#RRGGBB), lightIntensity, lightAngle, lightDecay or lightDistance. |
| `keyframe(id, frame)` | Record the current transform at frame 1–100000 and extend the timeline if needed |
| `primitive(type, name, position)` | Add a cube, sphere, cylinder, cone, capsule, plane, rounded box (`rounded`) or torus |
| `mesh(name, xyz, faces, position)` | Create geometry from flat coordinates and arrays of zero-based face indices |
| `vertices(id, xyz)` | Replace all vertex positions without changing the vertex count |
| `move(id, xyz)` | Set position |
| `rotate(id, xyz)` | Set XYZ Euler rotation in radians |
| `scale(id, xyz)` | Set scale |
| `rename(id, name)` | Set a nonempty name of at most 128 characters |
| `log(value)` | Print a JSON value. Also available as `console.log(value)` |

Use synchronous JavaScript. QuickJS runs with a 32 MiB memory limit, a default 1.5 second execution deadline, and no browser, file, or network API. Commands and log entries must be JSON-compatible. A run may queue 1,000 entries, generate 400,000 vertices and return 4 million characters. Validation errors discard all edits. In the editor, choose a script limit from 0.5 to 30 seconds. **Cancel run** terminates the worker before it commits edits. **Find macros** filters saved names in this browser.

## Modeling and materials in 2.2

Run [assembly.js](examples/assembly.js) in a fresh scene. Commands accept an object ID, `"$last"` or `"@Name"` when that name identifies exactly one object. The scene snapshot stays unchanged during a run.

| Command | Effect |
| --- | --- |
| `finish(id, faces, settings)` | Assign an independent material to base faces. Use null for settings to restore the base. A null face list uses the script selection. |
| `modifier(id, "add", type, options)` | Append an enabled modifier. Options use the fields below. |
| `modifier(id, "set", index, options)` | Change settings or set `enabled` to false. Indices start at zero. |
| `modifier(id, "move", index, destination)` | Move to another existing stack position. |
| `modifier(id, "remove", index)` | Remove one modifier. |
| `modifier(id, "apply", index)` | Bake the enabled stack through this position. Protected geometry or loss of UVs, masks or seams stops the run. |
| `boolean(id, target, operation)` | Append a live union, difference or intersection. The target remains visible and editable. |
| `parent(id, parentId, keepWorld)` | Parent or detach with null. The default preserves the current world transform on static objects. False keeps local transforms. |
| `group(ids, name, keepWorld)` | Parent the objects to a new empty at the origin. The empty becomes $last. |
| `origin(id, worldXYZ)` | Move a static mesh origin while preserving world geometry. Apply modifiers and unparent children first. |
| `pivot(worldXYZ)` | Set the cursor and switch to its transform pivot in the editor. |

Supported stacks include subsurf (levels), mirror (axis), array (count, offset), bevel (amount, segments, profile), solidify (thickness), smooth (strength, iterations), decimate (ratio), displace (strength, scale), triangulate, deform (axis, deform, angle), shrinkwrap (targetId, strength, amount) and boolean (targetId, operation). Surface settings include clearcoatRoughness from 0 to 1 and thickness from 0 to 5. Apply topology-changing modifiers before assigning face finishes.

```js
lumen.primitive("cube", "Block", [4, 0, 0]);
lumen.primitive("cube", "Cutter", [4.8, 0.4, 0.3]);
lumen.boolean("@Block", "@Cutter", "difference");
lumen.modifier("@Block", "apply", 0);
lumen.move("@Cutter", [8, 0, 0]);
lumen.origin("@Block", [4, -1, 0]);
lumen.pivot([4, -1, 0]);
```

## Batch processing

Install dependencies with `npm ci`. Put JavaScript in a plain file and run from the repository root.

```sh
npm run automate -- macro.js output first.lumen second.lumen
npm run automate -- macro.js meshes first.lumen second.lumen --obj
```

Each file gets its own scene. No objects are selected in batch mode. Existing output files are protected. Errors are reported per input and cause a nonzero exit code. OBJ writes visible geometry without rigs, materials or animation.

[The motion example](examples/motion.js) uses the default Cube, Sun and Camera. Run it once in a new project. Select Cube, open Animation and switch between Lift and Slide. Keyframes record transforms. Lens and lighting settings remain static.

## Scene Explorer and mesh merging (2.4.1)

[Download the pedestal example](examples/folders.js) or run this in a new project.

```js
lumen.createFolder("Furniture");
lumen.createFolder("Tables", "@Furniture");
lumen.duplicate("@Cube", "Second", [2, 0, 0]);
lumen.moveToFolder(["@Cube", "@Second"], "$lastFolder");
lumen.mergeMeshes(["@Cube", "@Second"]);
lumen.rename("$last", "Table");
```

Use a folder ID, a unique `"@name"`, or `"$lastFolder"` for the most recently created folder in the current run. Object and folder names are resolved separately. Use IDs for duplicate names. Commands run in order. A failed command rolls back the entire run.

| Command | Effect |
| --- | --- |
| `createFolder(name, parent = null)` | Create at the scene root or inside a folder. Names allow 1–100 characters. |
| `renameFolder(folder, name)` | Rename without changing the folder ID. |
| `moveFolder(folder, parent)` | Move a subtree. Pass `null` to move to the root. Cycles are rejected. |
| `moveToFolder(objects, folder)` | Move one object or an array of objects. Pass `null` to return to the root. Transform parents stay intact. |
| `setFolderVisible(folder, boolean)` | Show or hide current contents, including nested objects. |
| `setFolderLocked(folder, boolean)` | Lock or unlock current contents, including nested objects. |
| `removeFolder(folder)` | Keep objects and subfolders by moving them up one level. |
| `mergeMeshes(objects, active)` | Combine at least two distinct static meshes. The optional active mesh defaults to the first listed. The result becomes `"$last"`. |

The merge follows Ctrl+J rules. It retains the active object's name, transform, folder and smoothing settings. Materials, face assignments, UVs, masks and seams are preserved. It does not weld vertices. Show and unlock the meshes and resolve modifiers, rigging, animation or dependent objects first.

`lumen.folders` lists starting folder records with `id`, `name` and `parentId`. Each entry in `lumen.objects` also exposes `folderId` (null at the root), `visible` and `locked`. These snapshots reflect the start of the run. Use command references for objects and folders created during the script.

## Creative Suite 3.0.0

```js
lumen.primitive("cube", "Source block", [3, 0, 0]);
lumen.duplicate("$last", "Mapped block", [3, 1, 0]);
lumen.uv("$last", "box");
lumen.delete("@Source block");
lumen.exportGLB();
```

- `lumen.uv(id, "box")` projects box UVs. For explicit mapping, pass one loop per base face, with a pair per corner in face order. A single triangle takes `[[[0,0],[1,0],[0,1]]]`. Linked copies retain their original UVs. Clear simulation caches and commit multiresolution detail first.
- `lumen.texture(id, imageDataURL, channel)` assigns an embedded base64 PNG, JPEG or WebP to an independent base material. Use `color` (default), `normal`, `roughness`, `metalness` or `emission`. Pass null to clear a map. A color image switches off nodes on the new material and sets the tint to white. Face overrides remain independent. Use valid local image data within the script result size limit. Remote URLs are rejected.
- `lumen.delete(id)` removes an unlocked object. Detach children, modifier targets and rig dependencies first. Select another Studio camera before removing the active one. Removing the last mesh user frees its geometry. Materials stay in the project.
- When a queued command fails, the diagnostic identifies the script call line, command number, operation and target where available. The previous document stays intact. Syntax errors and timeouts may occur before any command runs.

## Terminal workflow in 3.1.0

Use Node 24 and run `npm ci` with development and optional dependencies installed. Run the following from the repository root in a clean output directory. [Ripple](examples/surfaces.js) expects the default Cube and replaces it with a tapered flask, swept handle and animated stopper.

```sh
npm run --silent automate -- run examples/surfaces.js --output out/Ripple.lumen
npm run --silent automate -- run examples/surfaces.js --output out/Ripple.glb
npm run --silent automate -- inspect out/Ripple.glb --json
npm run --silent automate -- inspect out/Ripple.lumen --json
```

To modify the saved project, put `lumen.move("@Brass handle", [0.05,0,0]);` in `edit.js` and run these examples with fresh destination names.

```sh
npm run --silent automate -- run edit.js --project out/Ripple.lumen --output out/revised.lumen
npm run --silent automate -- run edit.js --project out/Ripple.lumen --output out/revised.gltf
npm run --silent automate -- edit.js out/batch out/Ripple.lumen out/revised.lumen --obj
```

- A fresh run starts from the editor's default scene. The CLI starts with no selection. Use IDs or unique names for portable scripts. Batch mode accepts multiple native inputs and emits one native project per input, or static OBJ files with `--obj`.
- Standard output contains one JSON record per job. Check `ok`, job index, input, requested output, script, warnings, log and any error. A failed job exits nonzero after remaining batch jobs run. Native counts include hidden objects and evaluated mesh instances. GLB and glTF counts reflect exported nodes and vertices, including splits for UVs and normals. The CLI checks those formats with the Khronos validator before writing. Use self-contained files for inspection.
- QuickJS receives scene data and queues commands. Scripts cannot choose host paths or fetch URLs. `--timeout 1500` sets JavaScript time in milliseconds (100–30000), and `--memory 32` sets the QuickJS heap limit in MiB (8–64). Preview ZIP jobs have a 300-second deadline. Other jobs have a 60-second deadline and a 768 MiB V8 old-space limit. These limits do not bound total native memory. Ctrl+C cancels the batch. Completed jobs remain. Outputs use a temporary file and an exclusive hard link on the destination filesystem. Existing files are never replaced.
- The terminal uses CPU geometry and a native canvas for packed PNG, JPEG and WebP textures. No browser, display or GPU is needed for export. OBJ omits images, materials and animation. Image previews require WebGL 2 in the editor or headless Chromium. Only the requested output path is written, even when the script requests an editor download.

## Bézier curves, lofts and sweeps

`lumen.curve` returns reusable input data. Validation and sampling happen when a loft or sweep consumes it. Use absolute XYZ coordinates for knots and handles. Four plain points on an open curve specify one cubic Bézier segment, with handles in the middle. For a chain of segments use objects such as `{point:[0,0,0], out:[1,0,0]}` and `{point:[2,1,0], in:[1,1,0]}`. Omitted handles coincide with their knot. Closed profiles connect back to the first knot automatically.

A curved tube with an open end at each side can be built as follows.

```js
const path = lumen.curve({
  points: [[0,0,0], [1,2,0], [3,2,0], [4,0,0]], resolution: 40
});
const profile = lumen.curve({
  closed: true, resolution: 24,
  points: Array.from({length:24}, (_,i) => {
    const a = i * Math.PI / 12;
    return [.15*Math.cos(a), .1*Math.sin(a), 0];
  })
});
lumen.sweep(profile, path, {name:"Tube", twist:Math.PI/2});
lumen.color("$last", "#408d9d");
```

- Sweep uses an XY profile at Z=0 and transports its axes along an open path. Twist is the total angle in radians. Adjust the path's resolution separately. Avoid abrupt reversals and profiles wider than the bend radius.
- For a tapered shell see the three `ring` calls in [Ripple](examples/surfaces.js). Loft accepts 2–128 sections, all open or all closed. Sections resample to a common resolution and align by minimum squared distance, including reversed order and closed seam shifts. Add intermediate sections for more control. Straight spans connect adjacent sections.
- Both operations accept `name`, `position`, `resolution` (3–256 segments), `smooth` and `generateUVs` (both default true) and `capped` (default false). Use simple planar end profiles for caps. UVs run across the profile and along the surface. Pack cap islands separately before baking. Check tight bends and crossing profiles in Inspector.
- Each operation creates an ordinary editable mesh and sets `$last`. Save the source script to change curve parameters and regenerate. A saved mesh has no live curve dependency.

## 4.0.0 production workflow

Run these from the repository root after `npm ci` with Node 24. Each command needs a fresh output name. Only ZIP jobs need Chromium. Install Chromium with WebGL 2 and set `LUMEN_CHROMIUM` to its executable if it is outside the detected locations. The CLI uses Playwright Core and accepts software WebGL through SwiftShader. Browser network requests are blocked. Pack images into your project first.

```sh
npm run --silent automate -- run examples/ripple-hd.js --output out/Ripple-HD.lumen
npm run --silent automate -- run examples/levels.js --project out/Ripple-HD.lumen --output out/Ripple-levels.lumen
npm run --silent automate -- run examples/previews.js --project out/Ripple-HD.lumen --output out/views.zip
npm run --silent automate -- run examples/compare.js --project out/Ripple-levels.lumen --output out/comparison.zip
npm run --silent automate -- run examples/reduced.js --project out/Ripple-levels.lumen --output out/reduced.glb
npm run --silent automate -- inspect out/reduced.glb --json
```

You can also paste the [flask script](examples/ripple-hd.js) into **File → Automate** on the default scene. Run it once, then replace the script with [the preview example](examples/previews.js) and click **Download previews** after it finishes. In the editor, a failed or cancelled render discards that run's edits. A successful modeling run is one undo step.

### Preview ZIP

```js
lumen.renderViews({
  views: ["front", "rear", "left", "right", "top", "perspective"],
  width: 640, height: 480, frame: 1, format: "png",
  antialias: true, background: "transparent", contactSheet: true, turntable: 12
});
```

- Queue one request per run. It uses the final scene. File paths belong to the CLI caller. A non-ZIP destination saves or exports the model and warns if a preview was requested.
- Use up to 12 views. The five orthographic directions above plus `bottom` share scale. Front looks from +Z and top from +Y. Use `"@Camera"` for a named camera's own framing. Use `selection: ["@Ripple", "@Brass handle"]` to frame particular meshes. Other visible objects remain in the shot. The camera and viewport stay unchanged.
- `turntable` adds up to 120 evenly spaced frames around world Y with the animation held at `frame`. Set `views: []` for just the orbit. Contact sheets contain the requested views. Scripted previews use Studio WebGL lighting without the fixed sweep, motion blur, path tracing or lens blur.
- Choose `png`, `webp` or `jpeg`. Set a six-digit hex background or request transparency. JPEG composites transparent pixels over Studio's background color. Antialiasing renders at twice the width and height before downsampling. Each dimension is 32–4096 pixels, with a 16-megapixel working frame, 128 million total output pixels and 128 MiB of encoded frames per batch. Device limits can be lower.

### Editable levels of detail

```js
lumen.generateLODs("@Ripple", {levels:[1, .65, .30, .10]});
lumen.renderViews({compareLOD:"@Ripple"});
```

The original is level 0. Supply up to eight decreasing triangle ratios. Copies are hidden, editable evaluated meshes. Reports give actual counts and reasons for missed targets. Safe levels are numbered consecutively. Check the report before requesting a specific number. The comparison request produces a labeled PNG in a ZIP for the original and up to eight variants at frame 1.

**Assets → Optimize** provides the same reducer, a side-by-side comparison and visibility controls. For CLI export, `lumen.useLOD("@Ripple", 1)` shows the first reduced mesh and hides its siblings. Level 0 restores the source. The visibility switch refuses to hide children of a source. Use a selected mesh export for such hierarchies. Native counts include hidden copies. Compare `visibleTriangles` with `exported.triangles` for a complete visible-scene export.

Sharp edges, boundaries, UV discontinuities and material splits constrain simplification. The reducer excludes degenerate triangles and only welds exactly coincident compatible edge pairs. It preserves the source transform and rigid animation. Bound or skinned meshes, morph targets, simulations, active sculpt masks and live target dependencies are skipped with diagnostics. Use the existing `mergeMeshes` command explicitly for compatible static parts. Keep independently moving objects separate. Rebuild copies after changing the source.

### Environment and reflections

```js
lumen.environment({preset:"softbox", intensity:1.2, rotation:45, background:false, quality:"balanced", probe:false});
```

- Choose `studio`, `softbox` or `sunset`, or load Radiance HDR or EXR in Studio. Specifying a preset replaces the imported map. Omit the preset to keep it. Adjust intensity from 0 to 20 and rotation in degrees. Hiding the sky keeps its lighting and highlights. The Rendered viewport uses these settings. Material mode retains its independent preview lights.
- Low uses a smaller map and skips the local probe. Balanced and high allow a local cubemap at the 3D cursor in Studio WebGL renders, with 128 or 256 pixels per face. Place the cursor outside geometry. The probe approximates nearby reflections from one point. It adds six scene draws and does not run in the interactive viewport or path tracer. [Compare finishes](examples/reflections.js) with a hidden sky.
- Native projects retain the map, settings, editable variants and originals. GLB and glTF export visible geometry, supported material properties, textures and animation. They omit Studio lighting, probes and the LOD switching relationship. OBJ contains static geometry, normals and UVs without material images, lighting or animation. Image files bake the visible result.

## 4.1.0 Automation and rigging

Open **Automate → Examples**. Choose **Rig character** on a copy of a matching multipart project or **Drive vehicle** in the starter scene. Choosing an example replaces the editor text. Review it before running. **Animation → Clip** switches matching tracks across the scene even without a selection. Select the rig to edit bone keys. **Exit preview** returns to the edit pose.

[Character script](examples/character.js) maps an existing set of named pieces. Change its names and rest coordinates for other assets. [Vehicle script](examples/vehicle.js) uses an unscaled parent, four rotating wheel assemblies, front steering and a keyed rear spoiler. Both run in the editor and CLI.

### References and tracks

Read the starting snapshot from `lumen.objects` and `lumen.materials`. Objects include local transforms, parentId, geometryId, flat vertices, faces, UV loops, masks, seams, modifiers, materialSlots, faceMaterials, vertexGroups, bones, skin, keyframes, clipName and otherClips when present. Imported skins use jointBinding. Commands are queued. Read the result in a subsequent run. Do not mutate the snapshot to edit the scene.

`lumen.object("Cube")` returns an existing object ID. Duplicate names require the ID. Creation commands return handles valid throughout the current run, including after another creation. Existing IDs, @name, $last and $lastFolder remain available. Bone creation returns its name. For a later rename use the saved bone ID from the snapshot. A clip's unique name on its owner is the lookup key. Use its new name after a rename.

Run this on the default cube. Bone head and tail are rest coordinates in rig space. Bone rotations are parent-local XYZ Euler angles in radians. Offsets are added in the parent's axes before rotation. IK targets and poles use rig space. Binding stores the rest mesh-to-rig matrix. Static parents may have different origins, rotations and nonuniform scales.

~~~js
const r = lumen.armature("Stand")
const root = lumen.bone(r,"Base",{head:[0,-1,0],tail:[0,0,0]})
const tip = lumen.bone(r,"Lid",{head:[0,0,0],tail:[0,1,0],parent:root})
const box = lumen.object("Cube")
lumen.bind(r,[[box,"automatic"]])
lumen.weights(box,[0,1],{set:{Base:.75,Lid:.25},lock:root})
lumen.weights(box,[0,1],{smooth:true})
lumen.weights(box,[],{unlock:root})
lumen.clip(r,"Lean")
lumen.boneKey(r,tip,1,"smooth")
lumen.editBone(r,tip,{rotation:[0,0,.5],limits:{min:[-1,-1,-1],max:[1,1,1]}})
lumen.pose(r,"save","Tilt")
lumen.boneKey(r,tip,24,[.2,.85])
lumen.pose(r,"reset")
lumen.pose(r,"load","Tilt")
lumen.clips(r,"preview","Lean",{frame:1,play:true,loop:true})
~~~

- Use `editBone(r,tip,{name:"Top",parent:root})`, `{mirror:true}` for a centerline branch or `{remove:true}` for an unused leaf. Cycles fail. Reparent children, release weights and clear dependent tracks and poses before deletion. A null parent creates a root. Rotation limits can be cleared with null.
- Replace automatic with a bone name or ID for rigid binding. Pass a third argument `{rebind:true}` to replace weights. Weight edits normalize up to four influences while reserving locked weights. Pass null for all vertices. Unlock before painting in the UI. `lumen.detach(box)` removes native skinning and restores any conversion backup.
- `lumen.ik(r,tip,{target:[.5,.5,0],pole:[0,0,1],depth:2,start:1,end:24,step:1})` samples the current clip and writes rotation keys. Omit start for a single pose. Pole solving assumes a connected two-bone chain. Playback has no live solver dependency. `lumen.constraint("@Camera","@Cube","aim",2)` creates sampled aim, copy or path motion on unparented objects.
- `lumen.convertMotion(r, pairs, {restClip:"Idle",restFrame:1,step:1,preview:true})` checks the proposed conversion and logs sample counts. First bind the pairs as in the character example. Use a fresh rig, one rigid mesh per mapped joint and static ancestors. Remove preview to commit. A preview checks conversion only. Other queued commands such as bind still apply. Use Undo after a trial. Scale changes, shear, shape tracks and ambiguous mappings require separate handling. The default step samples every integer frame. Source keys are backed up in the native project, excluded from playback and restored on detach.
- `clips(r,"create","New")` starts an empty clip. Use `clips(r,"duplicate","Lean",{to:"Copy"})`, `clips(r,"rename","Copy",{to:"Test"})`, `clips(r,"sample","Test",{frame:12})`, `clips(r,"clear","Test",{bone:tip,start:2,end:8})` or `clips(r,"delete","Test")`. Prefix each call with `lumen.`. Omit the bone and range to clear the clip. Position, rotation and scale can be keyed with `lumen.keyframe(box,8,"linear")`. Use linear, smooth, constant or two easing controls.

### Editing and output

Run on the starter scene. The Inspector scan can be expensive for dense meshes.

~~~js
const x = lumen.object("Cube")
lumen.geometry(x,"move",{vertices:[0],delta:[0,.2,0],radius:2,falloff:"smooth"})
lumen.geometry(x,"brush",{vertices:[1],kind:"inflate",radius:1,strength:.05})
lumen.geometry(x,"group",{name:"Corner",vertices:[0,1]})
lumen.geometry(x,"shade",{smooth:true,creaseAngle:.7})
lumen.geometry(x,"normals")
lumen.geometry(x,"unwrap")
lumen.surface(x,"Tiles",{pattern:{type:"checker",scale:6}})
lumen.bakePattern(x)
lumen.surface(x,"Gold",{color:"#dfae48",metalness:.85},[0])
lumen.applyTransforms([x],[0,0,0])
lumen.studio("Softbox")
const camera = lumen.frameShot("Front",1,[x])
lumen.camera(camera,{target:[0,0,0]})
lumen.diagnose(true)
lumen.renderViews({views:[],turntable:24,video:true,format:"webp",background:"#222222"})
~~~

- `applyTransforms(ids)` bakes local TRS into positions. Supply a world point to move origins. Supported animation is resampled on whole frames. Use unlocked unbound leaf meshes without live modifiers, layers, caches or shear.
- `lumen.mergeMeshes([a,b],a,{mode:"static",frame:12})` creates a separate baked mesh. Use `{mode:"rigged"}` for native parts on the same rig without object tracks. Both keep originals visible. Hide originals before exporting the copy. Omitting the third argument uses the original static join policy.
- `lumen.edgeLoop(x,[0,1])` selects through regular four-edge vertices. Use `lumen.geometry(x,"slide",{edge:[0,1],ratio:.1})` on a supported loop or supply edges. Brush kinds are grab with delta, inflate, pinch and smooth. Falloffs are constant, linear, sharp and smooth. Angles use radians. Unwrap projects and packs islands together.
- On plain meshes use geometry actions `"weld",{distance:.001}`, `"remesh",{resolution:24}` or `"retopo",{target:1000}`. Rebuilding rejects UVs, seams, masks, face finishes, groups, shape keys and skinning to avoid silent loss. Remesh and retopology need closed input.
- Surface names or IDs reuse a project material. A settings patch changes shared users. Pass face indices for overrides. Patterns include noise, wave, gradient, rings and checker. Baking makes an independent embedded 128×128 PNG for a single procedural color input. Use texture with normal, roughness and metalness channels for packed maps.
- Use renderViews with one view for a screenshot. For a PNG sequence use `lumen.renderViews({sequence:[1,24],background:"transparent"})` with a scene camera. Turntable video needs opaque WebP and VP8 support. Outputs are ZIP archives. The worker reports command progress and timings. Cancel before commit to discard the run.
- Diagnostics report components as information, positions in bytes, triangle counts, missing bone targets and weight or duplicate vertex examples. The optional overlap scan includes visible base meshes. Review contact findings before editing. A component may be an intentional separate part.
