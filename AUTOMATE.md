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

Use synchronous JavaScript. QuickJS runs with a 32 MiB memory limit, a default 1.5 second execution deadline, and no browser, file, or network API. Commands and log entries must be JSON-compatible. A run may queue 1,000 entries, generate 400,000 vertices and return 4 million characters. Validation errors discard all edits. In the editor, choose a script limit from 0.5 to 5 seconds. **Cancel run** terminates the worker before it commits edits. **Find macros** filters saved names in this browser.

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
