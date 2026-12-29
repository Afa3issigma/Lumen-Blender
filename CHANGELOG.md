# Lumen release history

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
