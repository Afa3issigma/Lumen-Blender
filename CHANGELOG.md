# Lumen release history

## 4.1.0 Automation and rigging

- ✅ Bind separate parts to a shared skeleton, edit weights and bone poses, convert object motion, bake IK and recover source tracks on detach. [Read the guide](AUTOMATE.md#410-automation-and-rigging).
- ✅ Select clips in Animation without selecting an object. Try the two built-in examples in Automate. Switch between clips, scrub, loop and preview.
- ✅ Script transform baking, origin changes, static or rigged merge copies, mesh tools, project materials, camera framing, diagnostics and preview output. The worker reports progress and supports time limits up to 30 seconds.
- ✅ Passed 102 tests, type checking and the production build. See [verification and scope](VERIFICATION-4.1.md) for measured results, supported inputs and outstanding limitations.

## 4.0.0 Automated previews, mesh optimization and reflections

**Release count** — 3.1.0 used one of the three available interim releases. The other two slots are retired. The 3.x sequence is complete.

- ✅ Render named cameras, standard views, contact sheets and turntables from Automate in the editor or terminal. Headless previews require Chromium with WebGL 2.
- ✅ Generate editable levels of detail, compare them in Assets → Optimize and choose a level for export. Protected seams and edges can limit reduction. Rigged meshes, morphs and simulations are skipped with a warning.
- ✅ Adjust environment intensity, rotation, sky visibility and quality. Studio WebGL can sample nearby objects with a local probe at balanced or high quality.
- ✅ [Reproduce the Ripple HD workflow](AUTOMATE.md#400-production-workflow) with the [editable flask example](examples/ripple-hd.js). Six views, eight orbit frames and one contact sheet rendered with transparency. Shell levels retained 2,744, 1,266 and 500 of 4,224 triangles. The lowest level shows visible faceting. The example exports the middle shell, a 1,318-triangle handle and the original animated stopper. Independent GLB inspection confirmed 2,680 of 5,880 visible triangles, three materials and one animation without warnings.
- ✅ Passed all 94 tests with `npm test`, plus `npm run typecheck` and `npm run build`. Chromium opened the native project, downloaded previews and switched levels. The CLI ran `examples/finishes.js` on a 2.4.1 project.

## 3.1.0 Headless Automate and surface modeling

**Release count toward 4.0.0** — 1 of 3 available 3.x slots used after 3.0.0. One more planned for previews, optimization and reflections. Reserve the last slot for a verified blocker only. No known blocker for this milestone.

- ✅ Run and inspect scenes in Node, batch edits, save native projects and export GLB, glTF or OBJ. JSON reports identify failed jobs. QuickJS limits, cancellation and exclusive output creation protect existing files.
- ✅ Build editable lofts and swept profiles with Bézier handles, seam alignment, twist, optional caps and UVs. [Try Ripple](examples/surfaces.js) or [read the guide](AUTOMATE.md#terminal-workflow-in-310).
- ✅ Verified with `npm test` (88 passed), `npm run typecheck` and `npm run build`. Chromium ran the same script, undid it and opened the terminal project. Mesh positions agreed within 1.4 × 10⁻¹⁷ units. Ripple has 690 native vertices and 1,368 triangles. GLB and glTF each retained 1,368 triangles, three materials and one animation with zero Khronos errors or warnings. The CLI also read an older 2.4.1 project.
- Keep the script for parametric edits. Sweep paths are open. Studio preview rendering remains browser-only.

## 3.0.0 Creative Suite

- ✅ **Rendering → Studio** frames all visible meshes or the selection from four angles. Choose the output dimensions first. Each angle reuses the dedicated perspective camera and updates the cursor for lighting. Existing user cameras stay intact. Switch on **Seamless backdrop** to add a curved, colorable floor and wall to the render only. The floor fits all visible meshes at the first frame. Turntables require the backdrop off.
- ✅ **Inspector → Scan intersections** runs a cancellable scan of visible base meshes. Select the reported faces to examine crossings or coplanar overlaps that could flicker. Shared borders are ignored. The scan does not apply modifiers, test solid containment or predict every depth-buffer artifact.
- ✅ **Rig & poses** exports and imports named pose libraries across projects. Use matching unique bone names and compatible local axes. Choose a blend percentage before tapping a pose. Import keeps existing poses and numbers duplicate names.
- ✅ **Automate** adds object deletion, UV assignment, embedded texture maps and source lines for failed commands. See [the scripting guide](AUTOMATE.md#creative-suite-300).
- ✅ **Explorer** shows **Move here** beside **Scene** when the selection includes objects in a folder. Tap to move them back to the root while preserving transform parenting.

## 2.4.2 Two-tap folder moves

- ✅ Select an object in Explorer and tap **Move here** beside a folder. The folder opens to show the moved selection.

## 2.4.1 Automate for Scene Explorer

- ✅ Seven folder commands and `mergeMeshes` are available in Automate and the batch runner. Browse `lumen.folders` and object membership, visibility and lock flags. [See the commands](AUTOMATE.md#scene-explorer-and-mesh-merging-241) or [try the example](examples/folders.js).

## 2.4.0 Scene Explorer & Performance

- ✅ **Explorer** replaces the Outliner. Use the folder button to create folders, double-click names to rename, and drag objects or folders to organize them. Drop onto Scene to move to the root. Removing a folder keeps its contents. Older collections become folders when opened.
- ✅ Click a folder to select its contents, or Shift-click individual objects. Search by object or folder name, filter by type, hidden or locked status, and isolate the results. Folder visibility and lock controls set the flags on all current descendants. Dropping an object on another object reparents it while preserving its world transform where supported.
- ✅ **Merge meshes** or **Ctrl+J** combines visible, unlocked static meshes in the active mesh's coordinate system. It keeps the active name, parent, folder and smoothing settings. It preserves material assignments, UVs, seams and masks and leaves other linked copies intact. It does not weld vertices or perform a Boolean union. Resolve animation, rigs, modifiers, custom metadata and external dependencies first. Clear face finishes before subsequent topology edits.
- ✅ In **View**, save and restore named layouts on this device, including the side panel, workspace, shading, camera inset and timeline. Reset layout restores the default view. **Ctrl+Space** toggles fullscreen. **Assets** offers searchable project material previews before assignment.
- ✅ **File → Export → Check GLB export** estimates base, evaluated and indexed vertex totals and flags data loss. Hard edges, UV seams and material splits can add vertices.
- ✅ Background subdivision, smoothing, welding and export checks show progress and support cancellation. Explorer edits reuse unchanged mesh buffers for undo. The status bar adds active frame time alongside estimated buffer and texture memory.

## 2.3.3 Viewport menu

- ✅ The right-click menu stays open when the pointer leaves. Choose an action, click outside or press Escape to close it.

## 2.3.2 Desktop context menu

- ✅ Suppress the browser menu when a right-click lands on the newly opened Lumen menu or viewport controls.

## 2.3.1 Desktop viewport

- ✅ A quick right-click opens the menu on release. Holding for 300 ms or moving more than 5 pixels keeps it closed while you pan.

## 2.3.0 Animation & Studio

- ✅ Imported GLB and glTF transform tracks keep fractional frame times, independent interpolation modes and cubic tangents. Quaternion playback follows the short arc for linear rotation tracks. Changing **Animation → Playback → fps** preserves key times in seconds across clips. Clear simulation caches first.
- ✅ **Animation → Clips** shows the last key time in seconds and the number of distinct key times. **Export clip GLB** writes scene geometry and only the named animation across objects. The regular GLB and glTF buttons still export all clips. Shape weights and physics caches are outside this export path.
- ✅ Click a diamond or graph point to edit a fractional key. Dragging a diamond snaps to a whole frame. Custom easing and edited mixed interpolation can require baking on export.
- ✅ **Rig & poses → Two-bone pole target** controls elbow or knee direction in rig space. The solver respects rotation limits and reports the remaining distance.
- ✅ **Rendering → Studio lighting** offers Softbox, Golden hour and Neon. Switching presets reuses three editable area lights aimed at the cursor. Existing scene lights stay on.
- ✅ Automate can configure cameras and lights and create named clips. [Run the motion example](examples/motion.js) in a fresh project.

## 2.2.0 Modeling & Materials

- ✅ Slim dark scrollbars use Lumen's orange accents on hover and drag in Chromium. Firefox uses thin themed scrollbars. High contrast mode keeps system controls.
- ✅ Selected bevels now close corners where three edges meet. In **Modeling → Edge**, select two equal boundary loops to loft with sections, twist and bulge. Loop cuts now adjust in increments of 0.1%. Vertex tools add surface snapping and four proportional falloffs.
- ✅ **Auto retopology** rebuilds a closed base mesh in a worker. The isolated copy targets an approximate quad count using a voxel grid and surface projection. Exit isolation to see the original. Thin features may disappear and the output does not follow anatomical edge loops.
- ✅ **Face finishes** assigns presets or project materials to selected faces. Project a decal from one face onto a static surface. Decals are independent child meshes. Clear finishes before changing topology. Use GLB or glTF for multiple finishes. USDZ needs one material per mesh.
- ✅ **Physical surface** adds coat roughness and glass thickness. Try the Pearl preset. Node patterns add waves, rings and gradients with an image preview and PNG download.
- ✅ [Automate](AUTOMATE.md) gains stack editing, live Booleans, face finishes, parenting, grouping, origin placement and cursor pivots. Difference subtracts the cutter. [Try the example](examples/assembly.js).

## 2.1.0 Selected edges and automation

First of four planned updates toward Creative Suite.

- ✅ Choose **Modeling → Edge**, select edges with Shift-click and choose **Bevel**. Preview width, segments and profile. Apply in one undo step or cancel. **Bevel all** and the existing modifier remain available.
- ✅ [Automate](AUTOMATE.md) adds element selection, selected bevels, extrusion, subdivision, independent mesh copies, surface settings and a GLB download prompt. Try [the two-finish example](examples/finishes.js). Search saved macros by name, set a script deadline and cancel running work. Script geometry processing now runs in a worker.
- ✅ GLB and glTF omit ineffective emission strength settings and retain active emission. Tested with black emission, zero strength and an emitting control.
- Selected bevels support three-face solid corners with up to two selected edges meeting at each corner. Width is local. Strip UVs need packing for baking. Separate objects can have different finishes. Per-face material assignment remains open.

## 2.0.2 Menu spacing

- ✅ File, Edit, Add, View and Select have larger click targets and clearer hover states. On small screens they share a dedicated row.

## 2.0.1 Infinite viewport grid

- ✅ The ground grid extends to the horizon as you pan and zoom in perspective and orthographic views. Fine lines fade into larger intervals while snapping stays at the chosen spacing.

## 2.0.0 Signature

### Workspaces

- ✅ **Blueprint** shows world bounds in orthographic views. Enter dimensions along the object's axes, resize proportionally, align edges or centres to another mesh or the cursor, and load a reference plane.
- ✅ **Generator** adds terrain, skylines, fluted vessels and spiral stairs at the cursor. Recipes stay editable in saved projects. Preview alone hides other objects in this workspace until conversion. Choose **Convert to mesh** before editing individual vertices. The vessel is an open surface. Inspect thickness and boundaries before printing.
- ✅ **Playground** lets you try changes on a scene copy. Discard restores the original. Keep changes creates one undo step. Autosave protects the original during a trial. Downloads and library saves are independent.
- ✅ **Inspector** detects duplicate and degenerate faces, open edges and inward shells. Review flagged faces before repairing closed shells, especially for intentional cavities.
- ✅ **Learn** guides you through extruding and beveling a block and animating a lift. Practice objects stay editable in your scene.
- ✅ **Automate** imports and exports JavaScript macros. Scripts can generate meshes, assign colors and key transforms. See [Automate](AUTOMATE.md).

### Rendering and files

- ✅ **Studio** adds EXR lighting, JPEG and WebP stills, and turntable sequences. Place the cursor at the pivot, choose a camera and export frames for one orbit around the vertical axis.
- ✅ Import filled SVG paths, COLLADA, 3MF and USD assets. Select related files together for OBJ with MTL and local textures or glTF with external buffers. SVG artwork fits a four-unit span.
- ✅ Export 3MF geometry in millimetres or a static USDZ scene. Keep the original .lumen project for editable modifiers, animation and material settings. Format support varies by loader and asset.

## 1.6.0 Studio

### Rendering

- ✅ Open **Rendering → Studio** to select a scene camera and render the timeline frame without the editor grid, gizmos or outlines. Choose perspective or orthographic projection, exact pixel dimensions, a transparent background or a sky, and a tone mapper.
- ✅ Load a Radiance HDR environment, rotate it and control its strength. The WebGL camera renderer supports shadows, screen-space ambient occlusion and reflections, bloom, distance fog, point and spot light scattering, camera focus and temporal motion blur. Studio controls affect the downloaded image and last render preview. The main editor keeps its interactive shading.
- ✅ **Export frames** produces a ZIP of numbered PNGs. Import the sequence in a video editor at the project's fps. The first and last frames are inclusive. A one-frame selection downloads a single PNG. Use Cancel to stop a batch between samples. Leaving Studio cancels the job.

### Assets and performance

- ✅ Save a mesh with its modifiers and material in **Assets → Local mesh library**. Search by name or tags. Insert a separate copy or choose Linked to share the same geometry and material among linked inserts in one project.
- ✅ **Assets → Optimize** can merge matching materials, compress the shared base color texture to WebP or reduce a mesh in a background worker. Generate LODs targets 50%, 25% and 12.5% of the evaluated triangle count. The new objects start hidden. Choose the desired level in the Outliner. The original stays editable.
- ✅ The Studio WebGL renderer batches compatible linked geometry using instancing. Viewport statistics include an estimate of mesh buffers and loaded image memory. Navigation can temporarily reduce pixel density for complex scenes.
- ✅ Use **File → Inspect scene** to relink missing base, normal, roughness, metalness or emission images. **File → Export → Pack project** checks these textures and embeds temporary image references in a portable .lumen file.

### Workspace

- ✅ Search the Outliner by name, type or collection. Select or isolate matches and use **Collect selection** to group objects without changing transform parents. Choose a camera inset for a second live view.
- ✅ Adjust panel and accent colors in Appearance, resize the sidebar and remap single-letter commands in File → Shortcuts. These preferences and the local asset library are saved in this browser.

### Limits

WebGPU path tracing is experimental, applies to stills only and requires a hardware adapter. Lumen reports when it falls back to WebGL. Screen effects use visible image data. Scattering uses up to four point or spot lights without volumetric shadows. Motion blur samples the animation across one frame. Output limits are 16 megapixels per image, 600 frames per batch and 256 MB of encoded PNGs. Device memory may impose lower limits. Audio is separate.

LOD copies have baked modifiers. Boundaries and UV seams may prevent further simplification. Level selection is manual. Use a .lumen project for rigs, animation, simulation caches, shape keys or modifiers with external object dependencies. Linked library inserts share data inside the destination project only.

## 1.5.0 Motion

### Animation workspace

- ✅ **Dope sheet** — Scrub to preview the scene. Use **Use pose** to copy the selected object's sampled transforms, shapes and bone rotations into the edit pose, or **Exit preview** to return without changing the scene. Drag a diamond to move a whole pose. Shift-drag copies it. Occupied frames are protected.
- ✅ **Graph** — Select a transform axis or bone, click a key, and edit its numeric value. Rotations use radians. Outgoing easing applies to the selected transform or bone key. Custom easing uses two cubic Bézier control values at one-third and two-thirds of the interval.
- ✅ **Clips** — Create or duplicate an action on the selected object. Add clips as strips and set their start, duration and fade-in in frames. Later strips blend over earlier strips. Give the mix a new name and bake it to editable keys before switching objects or leaving the timeline. Strip arrangements are temporary.
- ✅ **Playback** — Choose a camera, change the end frame, fps, speed and looping, or load a local audio guide. Audio starts at the first frame and lasts only for the current timeline session. Motion paths show the selected origin in world space. Onion outlines show its current geometry at transforms five frames before and after the playhead.
- ✅ **Constraints** — In Object → Bake constraints, choose a target to copy position, aim the local negative Z axis, or follow the first Bézier path node. These operations bake a new clip on an unparented object.

### Rigging

- ✅ **Rig & poses** — Select a native armature, choose a tip and set a target in rig coordinates. Solve IK and record the result with Keyframe. Joint limits use local XYZ radians. Save poses in the project. Skeleton tools add child bones, mirror a branch across X, save templates in this browser, and transfer rotation keys between matching bone names.
- ✅ **Weight painting** — On a bound mesh, use Edit → Vert → Paint weights. Drag across rest vertices to set the selected influence. The brush reaches through thin surfaces. Blue is zero and red is full weight. One undo restores the stroke.
- ✅ **Clothing and expressions** — Transfer weights from the closest triangles of a skinned mesh with matching rest transforms. Capture shape keys from meshes with matching local vertex order and faces. Animate facial expressions or other shapes using the sliders and Keyframe.

### Simulation

- ✅ **Physics** — Assign rigid boxes, spheres, static boxes, cloth or soft bodies in Object → Physics. Set gravity, floor, wind, velocity, mass and bounce. Tether two rigid bodies at their initial distance. Pin selected vertices for cloth and soft bodies. Bake from the edit pose in a background worker and scrub to preview.
- ✅ **Particles & fur** — Generate a seeded burst or a small fluid simulation using particle density relaxation. These use wind, gravity and the floor. Generate tapered strands as a separate editable child mesh on the rest surface.

### Limits and file handling

Rigid simulations use base mesh bounds and produce editable clips. Cloth and soft bodies use particle networks with rigid and floor contacts, without self-collision. Use unparented, unskinned meshes. Baking replaces their vertex caches. Clear a cache before editing the base geometry. The solver limits deformable meshes to 1,600 vertices and 150,000 vertex frames. Particle effects support 216 particles and 25,000 particle frames. Fluid output is a particle mesh.

Save a **.lumen** project for editable rig settings, poses, shape keys and caches. GLB and glTF preserve additional native bone clips and sample eased tracks at project fps. Mesh exports omit cameras, vertex caches and audio, and capture shape sliders at their edit values. Save the project before exporting.

## 1.4.0 Creation

- ✅ **Modeling** — In Edit → Edge, Shift-click to toggle edges. Orange shows selection and red shows unselected UV seams. The Object panel measures selected edges or the distance between two vertices. Slide along quad strips, bridge two equal-size open boundary loops with twist, or cut at a local axis offset.
- ✅ **Modifiers** — Adjust bevel segments and profile, weight smooth normals by face area, or project onto a target with Shrinkwrap. Geometry nodes support branching, joining, editable Bézier tube paths, arrays and deformation. Choose node inputs and an output in the modifier panel.
- ✅ **Sculpt** — Paint, erase and invert masks, mirror strokes, save brush presets, subdivide locally, switch between coarse and fine detail and adjust sculpt layer strength.
- ✅ **UVs and paint** — Mark seams, run Smart unwrap, then drag, rotate or scale islands. Paint or stamp decals directly on a UV-mapped model. Painting updates the shared base color texture and bakes procedural color on the first stroke.
- ✅ **Materials** — Import reference planes and physical texture maps. Use green for roughness and blue for metalness. Adjust clearcoat, IOR and iridescence, choose preview lighting, connect procedural nodes, bake color and save materials in this browser.

### Limits

Smart unwrap uses planar projections and grid packing. Check islands for distortion and overlaps before painting. Baking produces a color texture. Preview lighting does not change the rendered scene.

Voxel remesh rebuilds closed meshes as quads and replaces UVs, seams and masks. Undo restores the old mesh. It does not generate animation-ready edge flow. Dynamic topology adds detail by subdivision. Multiresolution editing supports two levels. Save a .lumen project to retain editable nodes, sculpt layers and detail levels.

## 1.3.0

- GLB and glTF imports keep joint hierarchies, inverse bind matrices, vertex weights and joint transform clips. Imported joints appear as editable scene objects. Use **Object → Imported skin** to select a joint.
- GLB and glTF export includes required joints when exporting a selected mesh. Native armatures export as a joint tree per bound mesh. UV and shading splits inherit the source vertex weights.
- Select a bound mesh, choose **Edit → Vert**, then open **Object → Edit selection**. Choose a joint, set its percentage and click **Set selected weights**. Other influences share the remaining weight proportionally. Use Undo to reverse the whole edit.
- Use **Detach skin** to remove a binding before topology changes. The rest mesh remains editable. Saving a .lumen project first keeps a portable copy of the rig.

### Limits and verification

This release supports up to four influences per vertex. Weight editing uses vertex selection. Brush painting, morph targets, retargeting, FBX rig import and exact animation tangents remain open. Native rigs use local-space deformation. Topology-changing modifiers must be disabled for rigged glTF export. OBJ, STL and PLY still bake static geometry.

Run `npm test` for data and deformation checks. With `npm run dev` running, open `/tests/skin.html` to exercise two successive GLB and glTF round trips with selected export, UV splits, project serialization and animated joint weights. The page displays “Passed” after all checks succeed.

## 1.2.0

- The release badge stays visible on narrow screens. The browser tab also shows the version.
- GLB and glTF preserve mesh parent chains, local transforms and multiple named transform clips. A selected child exports with transform-only ancestors. Drag an Outliner item onto another to parent it. Local transforms stay fixed, so world position can change.
- File → Automate opens a JavaScript editor with API suggestions, console output, local macros and one-step undo. See [the scripting guide](AUTOMATE.md) for batch processing.
- File → Project history stores up to 12 named snapshots with thumbnails in this browser. Restore supports legacy raw autosaves. Storage errors now surface in the editor.
- File → Inspect scene checks mesh connectivity, repeated indices, duplicate faces, edge winding, local image availability, missing materials and vertex limits.
- View includes selection isolation and fullscreen. The Outliner includes grid spacing, visibility and exposure controls. The status bar includes visible base vertex counts.
- Added adjustable loop cut placement, UV interpolation along the cut and stylus pressure for sculpt brushes.
- Playback uses elapsed time and has a 0.25× to 4× multiplier. Armature keys capture bone rotations. Mesh properties let you choose a rig, and bound meshes deform without requiring a modifier.
- PNG capture offers resolution multipliers and transparent backgrounds.

### Boundaries of this release

- Keep original source files. Imported skeletal bindings, morph targets, advanced texture channels and exact animation tangents are still unsupported. A mesh export bakes the current native pose. Animation clips with matching names share a timeline. Rigs use local-space weights. Use aligned origins.
- Inspector checks base geometry. It does not prove a mesh is watertight or find every geometric intersection.
- Snapshot history and macros are local to the current browser and origin. A downloaded project remains the portable backup.
- The broader wishlist is open. Remaining work includes rig interchange, more modeling and sculpting tools, texture painting and baking, constraints, simulation, additional formats and renderers, plugin support and the remaining signature workspaces.

## 1.1.0

- Export visible meshes or just the selected visible meshes. Project saves still include the entire scene. Invalid geometry and mismatched UVs now produce errors.
- Keep UV seams through indexed mesh export, triangulation and face reversal. Reuse vertices where topology, normals and UVs match.
- Round-trip basic glTF materials, embedded base color and normal images, shared material references, names and mesh extras. Preserve distinct materials with identical colors.
- Import the first glTF clip's mesh transform keys at the scene frame rate. Export object keys as a single timeline. Smooth curves become linear.
- Save native JSON projects as `.lumen`. Drop either a legacy JSON project or a .lumen file into the editor to open it.

### Known limits

Mesh import flattens hierarchy and uses the first material per mesh. Skins, parent animation, additional clips, texture transforms, advanced maps and original split normals are not preserved. Keep original assets. External glTF dependencies must be embedded.

### Browser regression test

Run `npm run dev` and open `/tests/io.html` on the development server. A successful GLB and glTF round trip displays “Passed”.

## 1.0.1

- Show the installed release in the menu bar on wider screens and in the welcome dialog on all screens. Both use the version in `package.json`.
- Keep the project file format unchanged.

## 1.0.0

- Added the editable React and Vite source to the repository root, with a lockfile for reproducible builds.
