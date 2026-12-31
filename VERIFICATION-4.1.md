# 4.1.0 verification

Reproduce the examples with **Automate → Examples** and the [API guide](AUTOMATE.md#410-automation-and-rigging). Run `npm test`, `npm run typecheck` and `npm run build`. All passed, including 102 tests. Vite still reports large chunks.

| Wishlist area | Checks and limits |
|---|---|
| 1. Rigging | Verified shared binding, rest placement, automatic blending, weight locking, cycle and invalid weight rejection, rotation, reset, save/reopen, undo and redo. IK bakes keys. There is no persistent live IK controller. |
| 2. Animation | Verified both source clips, GLB reimport, independent playback ranges and clip switching on desktop and in touch-enabled Chromium at 390 × 844. Conversion supports one rigid part per mapped joint, static ancestors and integer samples. Previewing an animated scale change or shear raises a diagnostic. Clip names act as keys and change on rename. |
| 3. Object edits | Verified animated transform and origin changes, static copies, compatible native rig copies and refusal of unsafe joins. For a rejected merge, check modifiers and clip names, then choose a static frame copy or keep parts separate. |
| 4. Geometry | Partial. The API wraps existing mesh operations and adds grouped edits. Automated coverage includes groups, packed unwrap and the existing topology tests. Every brush and mesh combination has not been exercised. Rebuilding refuses protected attributes. |
| 5. References | Verified same-run creation handles, old references and duplicate-name errors. Read persistent IDs in the next snapshot. |
| 6. Materials | Verified shared assignments, per-face overrides and a procedural PNG through save/reload. The library exposed to scripts is the current project's materials. Baking covers a single procedural color pattern. |
| 7. Rendering | Verified three distinct transparent 180 × 180 frames through the Lumen renderer. FFprobe decoded all six frames of a 128 × 128 VP8 WebM turntable. Video requires opaque WebP support. Other browser engines and physical phones remain untested. |
| 8. Execution | Verified sandbox isolation, interruption, rollback and timing output. Progress callbacks run in the host and post to the editor. The QuickJS script itself queues commands synchronously. |
| 9. Diagnostics | Partial. Reports include export preflight, overlap scans, component counts, duplicates and native weights. Memory is an estimate for positions only. Component count alone does not imply damage. |
| 10. Reference | Verified both shipped examples in the browser editor. Search, signatures and option suggestions are available. Parameter suggestions cover options listed in brace signatures. |

## Private fixture check

The supplied project was read as a test input. No user project files are included in this repository. Source geometry comprised 12 parts, 21,246 vertices and 41,546 triangles. The character example attached the existing parts to 14 joints. It uses rigid weights to reproduce independent motion. Blending was tested separately on a parented mesh.

- Compared nearest source world positions for Walk frames 1, 7, 13, 19 and 25 and Lookout frames 1, 37 and 73. Maximum distances were below 1.2 × 10⁻¹⁵ in the native project and 5.9 × 10⁻⁸ after GLB reimport, within a 10⁻⁶ tolerance.
- A 0.35-radian elbow or knee rotation moved the corresponding part by up to 0.1391 or 0.1572 local units per coordinate. The other tested limb and torso stayed fixed. Reset restored the starting positions. The two-bone ankle target with a pole on a separate clip reproduced within 10⁻¹⁵ units after baking and reopening.
- Khronos validation reported zero errors or warnings. Reimport retained Walk at one second and Lookout at three seconds. The loader split face materials into 108 skinned primitives with 52 used materials. Native object count and editable rig controls are not preserved through GLB. Use the native project for editing.
