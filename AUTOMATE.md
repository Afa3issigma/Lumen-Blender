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

## API

`lumen.objects` is a snapshot. Each entry exposes `id`, `name`, `kind`, `position`, `rotation`, `scale`, `selected` and optional base mesh `faces` and flat XYZ `vertices`. Positions are local to the parent. Queued changes do not update this snapshot. Editing a linked mesh through `vertices` creates an independent mesh.

| Call | Purpose |
| --- | --- |
| `generate(kind, name, parameters, position)` | Create a terrain, skyline, vessel or spiral recipe using the lowercase kind |
| `color(id, hex)` | Assign a new mesh material using a six-digit #RRGGBB color |
| `keyframe(id, frame)` | Record the current transform at frame 1–100000 and extend the timeline if needed |
| `primitive(type, name, position)` | Add a cube, sphere, cylinder, cone, capsule, plane, rounded box (`rounded`) or torus |
| `mesh(name, xyz, faces, position)` | Create geometry from flat coordinates and arrays of zero-based face indices |
| `vertices(id, xyz)` | Replace all vertex positions without changing the vertex count |
| `move(id, xyz)` | Set position |
| `rotate(id, xyz)` | Set XYZ Euler rotation in radians |
| `scale(id, xyz)` | Set scale |
| `rename(id, name)` | Set a nonempty name of at most 128 characters |
| `log(value)` | Print a JSON value. Also available as `console.log(value)` |

Use synchronous JavaScript. QuickJS runs with a 32 MiB memory limit, a 1.5 second execution deadline, and no browser, file, or network API. Commands and log entries must be JSON-compatible. A run may queue 1,000 entries, generate 400,000 vertices and return 4 million characters. Validation errors discard all edits.

## Batch processing

Install dependencies with `npm ci`. Put JavaScript in a plain file and run from the repository root.

```sh
npm run automate -- macro.js output first.lumen second.lumen
npm run automate -- macro.js meshes first.lumen second.lumen --obj
```

Each file gets its own scene. No objects are selected in batch mode. Existing output files are protected. Errors are reported per input and cause a nonzero exit code. OBJ writes visible geometry without rigs, materials or animation.
