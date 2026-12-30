# Lumen development priorities after 2.0.1

**Handoff for the Codex chat developing Lumen**  
Baseline reviewed at [Lumen](https://lumen-blender-web.vercel.app/) • General-purpose browser-based 3D editor

## Where to start

The biggest opportunity is to let scripts perform the same edits as the interactive tools. Keep the beginner workflow simple and expose advanced controls when needed. Use the existing editor operations for both interfaces wherever possible.

If time is limited, prioritize these five outcomes in order.

1. Expand the JavaScript API so users can automate an entire modeling task.
2. Let artists bevel individual edges and shape surfaces precisely.
3. Give artists control over materials and studio lighting.
4. Preserve rigs, animation clips and timing across imports and exports.
5. Optimize geometry and keep the editor responsive during heavy operations.

The eight sections below rank work by area. Within each section, start at the top. Address confirmed data loss before adding features, regardless of section. The checklist describes desired outcomes. Some may already work in the current build. Verify them before writing replacement code. Check an item off when tested and record any remaining limits.

## Evidence from testing

| Test | Observation | Follow-up |
|---|---|---|
| Kestrel car, 2.0.1 | Automate created the model with custom meshes, independent colors and scaling. The saved project reopened with 7,369 base vertices, 13,374 triangles and nine materials. | Keep this workflow as a regression test. |
| Inspector, 2.0.1 | Inspector flagged 674 inward-facing body faces. After correcting the script’s winding and rebuilding, Inspector reported no issues in its checks. | Preserve face selection and winding diagnostics. Add separate intersection checks. |
| GLB export, 2.0.1 | Khronos validation reported zero errors and nine warnings about emissive strength on materials with zero emission. The GLB had 23,150 vertices. | Omit ineffective emission settings. Explain vertex splits before trying to remove them. UV seams and hard normals can require splits. |
| Animated character, earlier 1.3.0 test | All three clips and eight images survived. At 24 fps a walk track went from 73 samples to 27, changing duration from 1.090 s to about 1.083 s. | Retest on the current build before calling this an outstanding bug. Compare time stamps and poses as well as clip counts. |

The car is a test case. Keep all tools usable with arbitrary scenes. If the earlier files are available, use Kestrel.js, Kestrel.lumen, Kestrel.glb and Devin-Farmen.glb. Otherwise use equivalent test scenes. No external files are required to understand this brief.

## Priority 1 — Automation API

- [x] Set roughness, metalness, opacity, transmission and emission through scripts.
- [x] Select vertices, edges and faces programmatically.
- [x] Add, configure, reorder, disable and apply modifiers.
- [x] Script bevels, extrusions and subdivisions.
- [x] Script Boolean operations with useful error messages.
- [x] Duplicate and delete objects.
- [x] Parent and group objects with a choice to preserve world transforms.
- [x] Set origins and custom pivots.
- [x] Position cameras and configure lights.
- [x] Assign UV coordinates and textures.
- [x] Create and name animation clips from scripts.
- [ ] Support programmatic import and export with explicit file access.
- [x] Make execution limits configurable within safe bounds and allow cancellation.
- [x] Provide a persistent, searchable script library.
- [x] Report errors with line numbers, failing commands and affected objects.
- [x] Support headless modeling and batch export.

**First test** — Run a script that creates a mesh, bevels selected edges, assigns two finishes, duplicates the mesh and exports the result. Verify one Undo removes the successful run. A failed or cancelled run should leave the previous scene intact. Keep existing scripts using $last, lumen.mesh and lumen.color working.

## Priority 2 — Advanced modeling

- [x] Bevel individual selected edges.
- [x] Adjust bevel width, segment count and profile with a live preview.
- [x] Add precise loop cuts and edge sliding.
- [x] Bridge edge loops with twist and alignment controls.
- [x] Edit Bézier curves and their handles.
- [x] Loft surfaces between cross-sections.
- [x] Edit with non-destructive symmetry and centerline welding.
- [x] Offer proportional editing with multiple falloff types.
- [x] Add automatic retopology with a target density.
- [x] Add shrinkwrap and surface snapping.
- [ ] Support weighted normals and smoothing groups.
- [ ] Control crease strength for subdivision.
- [ ] Align reference images and adjust their opacity.
- [x] Enter exact dimensions and units.

**First test** — Bevel two adjacent edges of a cube, vary the profile, undo, redo and reopen the project. Unselected edges should retain their intended shape.

## Priority 3 — Materials and rendering

- [x] Add studio lighting presets and adjustable HDRI environments.
- [x] Assign materials per face.
- [x] Support clearcoat with independent roughness.
- [x] Support iridescent and pearlescent finishes.
- [x] Improve glass, transmission and refraction.
- [x] Project decals onto curved surfaces.
- [x] Expand procedural material nodes.
- [x] Paint directly onto textured meshes.
- [x] Bake textures and preview the result before export.
- [ ] Improve reflections and contact shadows.
- [x] Make ambient occlusion adjustable.
- [x] Add depth of field and bloom.
- [ ] Offer high-quality offline rendering.
- [x] Render turntables with consistent lighting and framing.

**First test** — Compare matte paint, polished metal and glass on the same model under two lighting presets. Reopen the project and check export fidelity in an independent viewer. Warn about unsupported effects.

## Priority 4 — Rigging and animation

- [x] Preserve source sample times and clip duration unless the user requests resampling.
- [x] Create, edit and switch between independent animation clips.
- [x] Export individual clips.
- [x] Expand inverse kinematics with pole targets and chain controls.
- [ ] Improve automatic weights and manual weight painting.
- [ ] Support bone constraints and joint rotation limits.
- [ ] Mirror rigs and weights.
- [x] Add a graph editor with editable interpolation curves.
- [x] Blend animations with adjustable transitions.
- [x] Create reusable pose libraries.
- [x] Retarget animations between compatible rigs.
- [x] Expand shape keys and animated shape weights.

**First test** — Import a model with three clips using different sample rates. Export unchanged at a project setting of 24 fps. Compare source times, rotations, clip lengths and poses. Test a skinned model separately from one animated through rigid parts.

## Priority 5 — Performance and stability

- [ ] Reduce viewport stalls during geometry generation.
- [x] Move expensive geometry work to Web Workers where useful.
- [x] Make heavy operations cancellable with visible progress.
- [ ] Instance repeated geometry on the GPU.
- [ ] Adapt viewport quality without changing final output.
- [ ] Offer optional WebGPU rendering with a WebGL fallback.
- [ ] Release unused resources in large projects.
- [x] Store incremental undo history where practical.
- [ ] Generate levels of detail with silhouette preservation.
- [x] Extend real-time performance diagnostics with frame time and memory estimates.

**First test** — Benchmark one large mesh and a scene with many repeated objects separately. Record input delay, peak memory and undo time on the same device before and after changes. Check cancellation and scene recovery.

## Priority 6 — Fixes and compatibility

- [x] Omit ineffective KHR_materials_emissive_strength settings when emission is zero.
- [x] Regression-test source animation timing across frame rates alongside Priority 4.
- [x] Preserve multiple materials on an imported mesh.
- [ ] Preserve multiple UV channels.
- [ ] Improve FBX skeletal import and identify unsupported data.
- [x] Avoid unnecessary vertex duplication while retaining UV seams and hard edges.
- [ ] Preserve custom normals.
- [x] Expand pre-export validation with actionable data-loss warnings.
- [x] Detect intersecting geometry in Inspector.
- [x] Flag overlapping surfaces and likely Z-fighting.
- [x] Show estimated export vertex counts beside base counts and explain differences.

**First test** — Export a non-emissive model and a genuinely emissive control. Validate both. Confirm the warning disappears without changing the control’s appearance. Test a second mesh with multiple materials, UV sets and split normals.

## Priority 7 — Interface

- [ ] Resize and detach panels.
- [x] Save and restore custom workspace layouts.
- [ ] Display multiple synchronized viewports.
- [x] Add a fullscreen viewport shortcut.
- [x] Search and preview materials in a library.
- [ ] Preview modifier effects before committing edits.
- [x] Customize shortcuts and detect conflicts.
- [x] Improve object organization, filtering and bulk actions.
- [ ] Show project thumbnails.
- [ ] Demonstrate tools interactively.
- [ ] Adjust interface scaling independently of the viewport.

**First test** — Save a two-view layout, reopen it on a smaller display and confirm every panel remains reachable. Provide a simple way to reset the layout.

## Priority 8 — Longer-term product ideas

Build on existing tools where they already cover part of an idea.

- [ ] **Automate Pro** — Add debugging, reusable functions, inline documentation, autocomplete and live geometry previews to Automate.
- [x] **Studio** — Combine lighting rigs, seamless backdrops, camera presets and final renders in a presentation workspace.
- [ ] **Geometry** — Provide visual nodes for procedural and parametric modeling.
- [ ] **Inspector Pro** — Explain findings, highlight affected geometry and preview repairs before applying them.
- [ ] **Assembly** — Connect objects using attachment points, hinges, constraints and adjustable component relationships.
- [ ] **Extensions** — Define a versioned plugin interface for tools, generators, modifiers and file formats with explicit permissions.

## Suggested first development pass

Start with the export warning fix, scriptable material settings and one end-to-end selected-edge bevel workflow. These give a small, testable release that touches automation, modeling and compatibility. Document the API with runnable examples. Report which items were already supported, which changed, which tests passed and what remains open. Keep the rest of this list for subsequent releases.

## 2.1.0 verification

- Ran [finishes.js](examples/finishes.js) in Chromium, downloaded the scene and verified single-step undo. Failed and cancelled runs left the scene intact. Khronos validation of this example returned zero errors and zero warnings. GLB and glTF tests cover zero intensity, black emission and an emitting control.
- Selected bevels support solid three-face corners with up to two selected edges per corner. Tested each cube edge and adjacent pair, live settings, cancellation, undo, redo and project reload. New UV strips require packing. Extrusion and subdivision require unmasked meshes without UVs or seams.
- Tested local macro search, worker cancellation and a 0.5-second deadline. The existing CLI processed two .lumen inputs and exported OBJ in a separate run. Browser downloads require a click. Script import, deletion, per-face finishes and source line diagnostics remain open.

## 2.2.0 verification

- Ran [assembly.js](examples/assembly.js) in Chromium. The exported GLB passed Khronos validation with zero errors and zero warnings. Automated tests cover modifier stacks, Boolean bounds, grouping, origins, lofts, snapping and bevel corners with three selected edges.
- Chromium checks covered face assignment, projected decals, PNG rendering, UV editing, painting, baking and scrolling at 700 px. GLB and glTF round trips retained multiple finishes and physical surface settings. Imported primitives may appear as separate objects. USDZ requires a single material per mesh.
- Auto retopology produced 1,536 quads for a target of 1,500. It works on closed meshes and can lose thin details. Clear face assignments before topology edits.
- Existing tools include edge sliding, bridges with automatic alignment and manual twist, Bézier handles, mirror welding, shrinkwrap, Blueprint dimensions, painting and baking. See the [release notes](CHANGELOG.md) for new controls. Unchecked items remain open.

## 2.3.0 verification

- [Rigid playback](tests/timing.html) uses three synthetic clips with 73, 31 and 18 samples. Checked GLB and glTF at 24, 30 and 60 fps, including timestamp equality at float32 precision, rotations, step positions and cubic scale. The 1.09-second clip kept all 73 samples. [Skin tests](tests/skin.html) check a separate 73-sample joint clip through two round trips plus deformed vertices.
- Ran [motion.js](examples/motion.js) in Chromium, switched from Slide to Lift and exported Lift alone. The downloaded GLB had one named animation, zero Khronos errors and zero warnings. Changing from 24 to 60 fps moved the last graph key from frame 49 to 121, still two seconds.
- Tested opposite pole directions and an unreachable target. Existing tests cover joint limits, editable easing, overlapping strips, matching-name retargeting and animated shape weights in projects. GLB clip export covers transforms and joints. Morph animation and simulation caches are outside this check.
- Studio tests confirmed that all three presets reuse the same lights and aim at the cursor. Rendered a Neon still and a three-frame turntable in Chromium with a local Radiance HDR, adjusted sky rotation, strength, ambient occlusion and bloom, and camera depth of field enabled. All three PNGs passed ZIP integrity checks.

## 2.4.0 verification

- Chromium checks covered nested folder creation, drag-and-drop, filtering, bulk locking and visibility, mesh merging, undo, redo, fullscreen, material assignment and restoring a saved camera-inset layout at a smaller window size. The inset uses a scene camera. Independent split-view navigation and detachable panels remain open.
- [Explorer tests](tests/explorer24.test.ts) cover legacy projects, folder cycles, linked geometry, negative scale, face materials, UVs, masks, seams, locks, dependency checks and undo after a geometry edit. See the [release notes](CHANGELOG.md) for merge restrictions.
- [Worker test](tests/jobs.html) cancelled subdivision, discarded a result after changing selection, then subdivided 4,096 faces to 16,384 and undid the operation. Processing stages appear in the status bar. The GLB check reports progress by mesh. Other expensive operations can still run on the main thread.
- GLB estimates use the indexed geometry builder. Corners share vertices only when topology, normals and UVs agree. The check flags unsupported animation data, hidden parents, UV loss and incompatible skin modifiers. It does not predict every downstream exporter split.

- Chromium also confirmed shortcut conflicts swap bindings. The merged two-cube GLB contained 48 vertices as predicted from 16 base vertices, with zero Khronos errors or warnings.

### Scene history benchmark

Local Node store benchmark on the same machine, four visibility edits and four undos per case. Delay measures the time to a zero-delay timer scheduled before the edit. Memory is peak process RSS, including runtime overhead. These figures exclude drawing and browser input handling.

| Scene | Version | Mean timer delay | Mean undo | Peak RSS |
|---|---|---:|---:|---:|
| 61,440 quads in one mesh | 2.3.3 | 453.84 ms | 280.58 ms | 312 MiB |
| 61,440 quads in one mesh | 2.4.0 | 4.25 ms | 0.12 ms | 184 MiB |
| Cube and 1,500 linked copies | 2.3.3 | 21.85 ms | 12.63 ms | 180 MiB |
| Cube and 1,500 linked copies | 2.4.0 | 19.12 ms | 0.28 ms | 179 MiB |

## 3.0.0 Creative Suite verification

- [Suite tests](tests/suite3.test.ts) cover landscape and portrait framing, render-only sweep geometry, camera reuse and protection, project reload, intersections and coplanar overlaps, UVs on linked copies, embedded images, command diagnostics, deletion safeguards, and pose library remapping and blending.
- Chromium ran an Automate script that duplicated and unwrapped the default cube. Inspector marked six overlapping faces on each cube. After undo, Studio exported a 640 × 360 PNG with three-quarter framing, Softbox lights and a seamless backdrop. At 390 px wide, touch controls set front framing and enabled the backdrop without horizontal overflow in Studio.
- Inspector scans visible base geometry in world space using fan triangulation, capped at 100,000 triangles and 12 million candidate comparisons. Coplanar overlap is a warning for possible Z-fighting. Near-parallel separated surfaces, modifier results and animation playback require separate review.
- Duplicate supports meshes. Delete protects locked objects, dependencies and the chosen Studio camera. Command errors include the JavaScript call line where available. Embedded images must be supplied by the script author. Arbitrary filesystem access remains unavailable.
- Pose libraries transfer local rotations by bone name. Use compatible joint axes. The Studio sweep stays fixed during a sequence and cannot be used for an orbit. See [release notes](CHANGELOG.md) for controls. Unchecked wishlist entries remain open.
