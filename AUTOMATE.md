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

## API

`lumen.objects` is a snapshot. Each entry exposes `id`, `name`, `kind`, `position`, `selected` and optional flat XYZ `vertices`. Positions are local to the parent. Queued changes do not update this snapshot. Editing a linked mesh through `vertices` creates an independent mesh.

| Call | Purpose |
| --- | --- |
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
