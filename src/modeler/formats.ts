import * as T from "three";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { objectsFromGroup } from "./io";
import { evaluateMesh, objectMatrixElements } from "./evaluate";
import { ancestors } from "./hierarchy";
import { triangulateMesh } from "./mesh";
import type { Doc } from "./types";

// Multi-material static geometry becomes one child per draw group, retaining UV corners.
function splitGroups(root: T.Object3D) {
  const meshes: T.Mesh[] = [];
  root.traverse((x) => {
    if (
      x instanceof T.Mesh &&
      Array.isArray(x.material) &&
      x.material.length > 1 &&
      x.geometry.groups.length &&
      !(x instanceof T.SkinnedMesh)
    )
      meshes.push(x);
  });
  for (const m of meshes) {
    const original = m.geometry,
      materials = m.material as T.Material[];
    const geometry = original.index ? original.toNonIndexed() : original;
    const children = geometry.groups.map(({ start, count, materialIndex }, i) => {
      const g = new T.BufferGeometry();
      for (const key of ["position", "normal", "uv", "color"]) {
        const a = geometry.attributes[key];
        if (a)
          g.setAttribute(
            key,
            new T.BufferAttribute(
              a.array.slice(start * a.itemSize, (start + count) * a.itemSize),
              a.itemSize,
              a.normalized,
            ),
          );
      }
      const child = new T.Mesh(g, materials[materialIndex ?? 0] ?? materials[0]);
      child.name = m.name + " " + (i + 1);
      return child;
    });
    const first = children.shift()!;
    m.geometry = first.geometry;
    m.material = first.material;
    for (const child of children) m.add(child);
  }
}
export async function readSceneFile(file: File, fps: number, files: File[]) {
  const ext = file.name.split(".").pop()!.toLowerCase();
  const manager = new T.LoadingManager(),
    urls = new Map<string, string>();
  const created: string[] = [];
  for (const item of files) {
    const url = URL.createObjectURL(item);
    urls.set(item.name.toLowerCase(), url);
    created.push(url);
  }
  manager.setURLModifier((url) => {
    if (/^(data:|blob:)/.test(url)) return url;
    const key = decodeURIComponent(url.split(/[\\/]/).pop()!).toLowerCase();
    const local = urls.get(key);
    if (!local) throw Error("Drop the accompanying file " + key + " with the model.");
    return local;
  });
  let finish!: () => void, wait: Promise<void> | undefined;
  manager.onStart = () => {
    wait = new Promise<void>((resolve) => {
      finish = resolve;
    });
  };
  manager.onLoad = () => finish?.();
  let failed = false;
  manager.onError = () => {
    failed = true;
  };
  try {
    const root = new T.Group();
    let note = "",
      clips: T.AnimationClip[] = [];
    if (ext === "svg") {
      const { SVGLoader } = await import("three/examples/jsm/loaders/SVGLoader.js");
      const data = new SVGLoader().parse(await file.text());
      for (const path of data.paths) {
        const info = path.userData as { style?: { fill?: string }; node?: { id?: string } } | undefined;
        if (info?.style?.fill === "none") continue;
        const shapes = path.toShapes();
        if (!shapes.length) continue;
        const g = new T.ShapeGeometry(shapes, 20);
        g.rotateX(Math.PI);
        const mesh = new T.Mesh(g, new T.MeshStandardMaterial({ color: path.color, side: T.DoubleSide }));
        mesh.name = info?.node?.id || file.name;
        root.add(mesh);
      }
      if (!root.children.length) throw Error("Convert strokes and text to filled paths first.");
      const box = new T.Box3().setFromObject(root),
        center = box.getCenter(new T.Vector3()),
        span = box.getSize(new T.Vector3());
      const scale = 4 / Math.max(span.x, span.y, 1e-8);
      for (const m of root.children as T.Mesh[])
        m.geometry.translate(-center.x, -center.y, 0).scale(scale, scale, scale);
      note = "Imported SVG fills at four units across the longest side. Strokes, text and gradients are omitted.";
    } else if (ext === "obj") {
      const { OBJLoader } = await import("three/examples/jsm/loaders/OBJLoader.js");
      const loader = new OBJLoader(manager);
      const mtl = files.find((f) => /\.mtl$/i.test(f.name));
      if (mtl) {
        const { MTLLoader } = await import("three/examples/jsm/loaders/MTLLoader.js");
        const library = new MTLLoader(manager).parse(await mtl.text(), "");
        library.setManager(manager);
        loader.setMaterials(library);
      }
      root.add(loader.parse(await file.text()));
      note = mtl
        ? "Imported OBJ and MTL materials."
        : "Imported OBJ geometry. Drop the MTL and texture files with it to include materials.";
    } else if (ext === "dae") {
      const { ColladaLoader } = await import("three/examples/jsm/loaders/ColladaLoader.js");
      const scene = new ColladaLoader(manager).parse(await file.text(), "")?.scene;
      if (!scene) throw Error("Invalid COLLADA scene.");
      root.add(scene);
      clips = scene.animations;
      note = "Imported COLLADA meshes and compatible transforms. Check rig and material compatibility.";
    } else if (ext === "3mf") {
      const { ThreeMFLoader } = await import("three/examples/jsm/loaders/3MFLoader.js");
      const data = await file.arrayBuffer();
      const models = unzipSync(new Uint8Array(data), { filter: (f) => /\.model$/i.test(f.name) });
      const xml = Object.values(models)[0];
      if (!xml) throw Error("Missing 3MF model.");
      const unit = strFromU8(xml.subarray(0, 4096)).match(/\bunit=["']([^"']+)/i)?.[1] ?? "millimeter";
      const scale: Record<string, number> = {
        micron: 1e-6,
        millimeter: 0.001,
        centimeter: 0.01,
        meter: 1,
        inch: 0.0254,
        foot: 0.3048,
      };
      if (!Object.hasOwn(scale, unit)) throw Error("Unknown 3MF length unit.");
      const group = new ThreeMFLoader(manager).parse(data);
      group.scale.setScalar(scale[unit]);
      group.rotation.x = -Math.PI / 2;
      group.name = file.name;
      root.add(group);
      note = "Imported 3MF geometry in metres. Print settings are omitted.";
    } else {
      const { USDLoader } = await import("three/examples/jsm/loaders/USDLoader.js");
      const data = await file.arrayBuffer();
      const ascii = new TextDecoder().decode(data.slice(0, 10)).startsWith("#usda");
      const group = await new Promise<T.Group>((resolve, reject) =>
        new USDLoader(manager).parse(ascii ? new TextDecoder().decode(data) : data, "", resolve, reject),
      );
      root.add(group);
      clips = group.animations;
      note = "Imported compatible USD meshes and materials. Check transforms, rigging and animation.";
    }
    if (wait) await wait;
    if (failed) throw Error("One or more texture files could not be decoded.");
    splitGroups(root);
    return { ...objectsFromGroup(root, fps, clips), note };
  } finally {
    created.forEach((url) => URL.revokeObjectURL(url));
  }
}
export function printArchive(doc: Doc, selected?: string[]) {
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  const resources: string[] = [],
    items: string[] = [];
  for (const o of doc.objects) {
    if (
      !o.geometryId ||
      !o.visible ||
      (selected && !selected.includes(o.id)) ||
      ancestors(o, byId).some((p) => !p.visible)
    )
      continue;
    const m = triangulateMesh(evaluateMesh(o, doc)),
      mat = new T.Matrix4().fromArray(objectMatrixElements(o, doc));
    if (!m.faces.length) continue;
    const id = resources.length + 1,
      mirror = mat.determinant() < 0;
    const p = new T.Vector3(),
      vertices: string[] = [];
    for (let i = 0; i < m.pos.length; i += 3) {
      p.fromArray(m.pos, i).applyMatrix4(mat).multiplyScalar(1000);
      if (!p.toArray().every(Number.isFinite)) throw Error("Non-finite vertex.");
      vertices.push(`<vertex x="${p.x}" y="${-p.z}" z="${p.y}"/>`);
    }
    const faces = m.faces
      .map(([a, b, c]) => `<triangle v1="${a}" v2="${mirror ? c : b}" v3="${mirror ? b : c}"/>`)
      .join("");
    const name = o.name.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");
    resources.push(
      `<object id="${id}" type="model" name="${name}"><mesh><vertices>${vertices.join("")}</vertices><triangles>${faces}</triangles></mesh></object>`,
    );
    items.push(`<item objectid="${id}"/>`);
  }
  if (!items.length) throw Error("No visible meshes.");
  return zipSync({
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>',
    ),
    "_rels/.rels": strToU8(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel" Target="/3D/3dmodel.model"/></Relationships>',
    ),
    "3D/3dmodel.model": strToU8(
      `<model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><resources>${resources.join("")}</resources><build>${items.join("")}</build></model>`,
    ),
  });
}
