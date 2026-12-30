# Codex task — Lumen 3.x to 4.0.0

Work in the Lumen repository. Implement and test the five improvements below using Lumen’s existing engine. Keep the editor general-purpose, preserve existing projects and Automate scripts, and keep generated assets editable. Start by checking the current version, repository instructions, existing APIs and tests. Then begin implementation in the same session. This is a development task, not a request for another wishlist.

## Hard release limit

**Ship at least one and at most three additional 3.x updates before 4.0.0. The next release after the chosen 3.x sequence must be 4.0.0.**

- Count every newly published 3.x update, including patches, hotfixes and public previews. The version already available when this task starts does not count. Internal commits, local tests and unpublished builds do not count.
- Default to two updates. Use one if everything is ready together. Use the third only for a concrete integration, compatibility or performance issue that needs its own release. Never schedule a fourth 3.x release or add filler releases.
- Keep a short count in the existing changelog or release notes so the limit survives across chats. Record what shipped, the remaining slots and any verified blockers. Use the repository’s actual version history to choose unused version numbers.
- Once three slots are used, continue fixes internally on the 4.0 branch. Do not rush an unsafe release, hide failures or call an incomplete feature finished to meet the cap.
- Follow the owner’s existing release and deployment permissions. This brief sets the release sequence and does not independently authorize production deployment. Clearly distinguish tested builds from published releases.

## Suggested sequence

| Milestone | Scope |
|---|---|
| First 3.x update | Headless execution and scriptable surface modeling. Establish shared operations, tests and documentation. |
| Second 3.x update | Automated previews, mesh optimization and environmental reflections. Combine with the first if ready. |
| Optional third 3.x update | Resolve a specific verified blocker or regression within these five systems. Skip if unnecessary. |
| 4.0.0 | Integrate and polish the five systems, verify compatibility, publish accurate documentation and run the complete workflow below. |

Do not expand this into a general editor rewrite or a longer roadmap. If a capability already works, verify it and fill only the gaps. Prioritize confirmed data loss and crashes. When time is tight, finish complete workflows in the order below.

## 1. Headless JavaScript execution — 10/10

Let a developer run the same Automate script from a terminal and the editor without clicking through the UI.

- Provide a Node.js entry point or dedicated CLI backed by the actual Lumen modeling engine. Share operation definitions, validation, serialization and exporters. Avoid duplicating geometry logic.
- Run JavaScript files, load an existing .lumen project, modify it and write a new editable project. Support GLB, glTF and OBJ output, scene inspection and batch jobs.
- Return machine-readable results with object, vertex and triangle counts, output paths, warnings and actionable errors. Include script location when available and a nonzero exit status on failure.
- Preserve script isolation. Expose only approved inputs and output destinations. Keep configurable time and memory limits, cancellation and safe file handling. Do not grant arbitrary host or network access to user scripts.
- Keep geometry generation and export usable without a display or GPU. Document any rendering-only dependencies.

Illustrative syntax, adaptable to existing conventions:

~~~sh
lumen run model.js --output model.glb
lumen run model.js --project scene.lumen --output revised.lumen
lumen inspect model.glb --json
~~~

**Pass when** a clean terminal session builds and inspects a model, the editor opens the result, and the same script produces equivalent geometry, materials and transforms in both environments. A failing or timed-out job must leave the original file intact and report which job failed.

## 2. Scriptable Bézier curves and surface lofting — 10/10

Replace repetitive manual vertex calculations with reusable curve and surface tools.

- Create Bézier curves with explicit control points and handles. Allow open or closed profiles, adjustable sampling resolution and smoothing.
- Loft continuous surfaces through multiple cross-sections. Handle mismatched sample counts, winding and seam alignment. Provide optional caps for closed profiles.
- Sweep a custom profile along a curved path with stable orientation. Support twist control and avoid unexpected flips.
- Generate consistent normals and UV coordinates. Retain editable parameters where supported and provide conversion to an ordinary editable mesh. Report invalid input clearly.
- Document examples for a curved tube and a tapered shell. Use the current Automate object-reference conventions.

Proposed interface, not a claim about existing commands:

~~~js
const path = lumen.curve({
  type: "bezier",
  points: [[0,0,0], [1,2,0], [3,2,0], [4,0,0]],
  resolution: 32
});
// profileA, profileB and profileC are closed curves defined by the caller.
lumen.loft([profileA, profileB, profileC], {
  smooth: true, resolution: 48, generateUVs: true, capped: true
});
~~~

**Pass when** a three-profile loft and a curved sweep can be generated, edited, saved, reopened and exported. Check for flipped normals, broken seams, degenerate triangles, non-finite values and unexpected holes. Reversing one profile should be handled or clearly diagnosed.

## 3. Scriptable rendering and camera previews — 9/10

Build on existing camera controls so one script can produce useful visual checks.

- Output PNG, JPEG and WebP with configurable dimensions, antialiasing and background. Support transparency in formats that allow it. Flatten JPEG against an explicit background.
- Frame a selection or the whole scene. Support named cameras, standard views, perspective, multiple views per run, contact sheets and turntable frames.
- Support headless rendering when a suitable backend is available. Give a precise capability error otherwise. Preserve the user’s active camera and viewport after rendering.

~~~js
lumen.renderViews({
  views: ["front", "rear", "left", "right", "top", "perspective"],
  width: 1920, height: 1080, background: "transparent",
  output: "previews/"
});
~~~

**Pass when** one script produces six correctly oriented, distinct views of an asymmetric object, plus a contact sheet and a turntable sequence. Check image dimensions, alpha, clipping, empty frames and consistent framing.

## 4. Automatic mesh optimization and LOD generation — 8/10

Generate lighter variants without destroying the editable source.

- Reduce triangles while preserving silhouette, sharp edges, UV seams, material boundaries and valid normals. Preserve skin weights and morph targets where supported. Warn and skip unsupported data rather than silently removing it.
- Detect duplicate vertices, weld compatible vertices safely and remove degenerate geometry. Make merging compatible static meshes optional. Keep independently animated parts and pivots intact.
- Generate named levels of detail with visual comparison, before-and-after statistics, actual reduction ratios and clear export behavior. Report why a target cannot be reached safely.

~~~js
lumen.generateLODs(objectId, {
  levels: [1.0, 0.65, 0.30, 0.10],
  preserveUVs: true, preserveSharpEdges: true, preserveMaterials: true
});
~~~

**Pass when** the original remains unchanged, reduced levels can be inspected and exported independently, and side-by-side renders show no avoidable seam or material damage. Treat percentages as target triangle ratios. Compare like-for-like counts before and after export.

## 5. Environmental reflections — 8/10

Make material previews useful for judging polished, matte, coated and transparent surfaces.

- Support HDRI import and selection, adjustable intensity and rotation, and independent background visibility.
- Improve physically based metal and roughness response, clearcoat reflections, glass transparency and refraction. Provide local reflection probes for nearby objects where supported.
- Include softbox studio presets and adjustable reflection quality. Use a documented lower-cost fallback on constrained devices. Persist settings in native projects and expose them to Automate.

~~~js
lumen.environment({
  preset: "studio", intensity: 1.2, rotation: 45, background: false
});
~~~

**Pass when** the same lighting setup visibly distinguishes matte, metal, clearcoat and glass. Rotating the environment must move highlights even with the background hidden. Verify save and reopen, compare two quality settings and document what each export format retains.

## Final verification and reporting

Use an asymmetric, textured model with several materials and a moving part as a reusable test scene. Generate it through Automate, run it headlessly, reopen the native project, create LODs, render previews and validate the GLB in an independent reader. Verify an older project still opens and a previous Automate script still runs. Include failure tests for invalid geometry, cancellation and unavailable rendering backends.

After each milestone report the version, publication status, 3.x slots used, verified changes, commands run, measured results and remaining limitations. Provide a runnable example, an editable project and preview images when supported. Use brief progress reports. Report blockers promptly. Do not claim unrun tests passed or introduce new feature requests to fill release slots.
