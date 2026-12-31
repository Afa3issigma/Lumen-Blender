import { bakePattern } from "./patternBake";
import { applyTransform, mergeCopy, geometry, diagnostics, loop } from "./editCommands";
import { studioRig } from "./lighting";
import { frameShot } from "./presentation";
import { rigCommands, rigMethods } from "./rigCommands";
import { reduceLevels, ready } from "./simplify";
import { lodSource, installLevels, useLOD } from "./studioCore";
import { setEnvironment } from "./environment";
import type { Views } from "./previews";
import { buildSurface } from "./surfaces";
import { removeObject, assignUV, assignTexture } from "./scriptAssets";
import { folderMethods, folderCommands } from "./scriptFolders";
import { mergeMeshes } from "./merge";
import { newClip } from "./motion";
import { configureShot } from "./lighting";
import { stack } from "./scriptStack";
import { reparent, setOrigin } from "./arrangement";
import { assignFaces } from "./finishes";
import { bevelEdges, initialBevel, type Edge } from "./edgeBevel";
import { catmullClark, extrudeFaces, edgeKey, edgeList } from "./mesh";
import type { MaterialAsset, Elem } from "./types";
import { recipes, addGenerated, generate, type Kind } from "./generator";
import { upsertKey } from "./anim";
import { makeMaterial } from "./materials";
import { validateMesh, type PolyMesh } from "./mesh";
import { meshFromSpec, defaultSpec } from "./primitives";
import { uid, type Doc, type Vec3, type PrimitiveSpec } from "./types";

export const methods = [
  [
    "geometry",
    "geometry(id,action,{vertices,radius,falloff,delta,kind,strength,distance,ratio,edge,target,resolution,smooth,creaseAngle,name}) — move, brush, group, weld, shade, normals, slide, remesh, retopo, unwrap",
  ],
  ["edgeLoop", "edgeLoop(id,[a,b]) — select loop"],
  ["applyTransforms", "applyTransforms(ids,worldOrigin?) — bake transforms or move origins"],
  ["bakePattern", "bakePattern(id) — pack a procedural color pattern as PNG"],
  ["surface", "surface(id,name,settings?,faces?) — assign or edit shared material, optional pattern"],
  ["studio", "studio(preset) — Softbox, Neon, Golden hour"],
  ["frameShot", "frameShot(angle,frame,ids) — Front, Side, Overhead, Three-quarter"],
  ["diagnose", "diagnose(checkOverlaps) — mesh, motion and export preflight"],
  ...rigMethods,
  ["object", "object(nameOrId) → existing object ID"],
  ["materials", "materials — starting project material library"],
  ...folderMethods,
  [
    "renderViews",
    "renderViews({views, width, height, format, background, selection, turntable, video, sequence, contactSheet, antialias, compareLOD}) — preview ZIP",
  ],
  [
    "environment",
    "environment({preset, intensity, rotation, background, quality, probe}) — Studio & rendered lighting",
  ],
  ["generateLODs", "generateLODs(id, {levels:[1,.65,.3,.1]}) — protected source, hidden copies"],
  ["useLOD", "useLOD(id, level) — show one variant, 0 restores original"],
  ["curve", "curve({points, closed, resolution}) — reusable Bézier descriptor"],
  ["loft", "loft([profiles], {name, resolution, smooth, capped, generateUVs}) — editable mesh becomes $last"],
  ["sweep", "sweep(profile, path, {name, twist, capped}) — XY profile, twist in radians"],
  ["folders", "folders — starting folder list with id, name and parentId"],
  [
    "mergeMeshes",
    "mergeMeshes(objects, active = first, {mode,frame}) — omit options for static merge, static or rigged for copies",
  ],
  ["modifier", "modifier(id, action, typeOrIndex, settings) — add, set, move, remove, apply"],
  ["boolean", "boolean(id, target, operation) — add a live Boolean"],
  ["parent", "parent(id, targetOrNull, keepWorld = true)"],
  ["group", "group(ids, name, keepWorld = true) — parent under a new empty"],
  ["origin", "origin(id, worldXYZ) — keep the static mesh in place"],
  ["pivot", "pivot(worldXYZ) — move the 3D cursor and use it for transforms"],
  ["finish", "finish(id, faceIndices, settings) — per-face material, null restores base"],
  [
    "material",
    "material(id, {color, roughness, metalness, opacity, transmission, emission, emissionIntensity, clearcoat, iridescence, ior})",
  ],
  ["select", "select(id, 'vert' | 'edge' | 'face', indices) — edges are vertex pairs"],
  ["bevel", "bevel(id, edges, {width, segments, profile}) — null uses selected edges"],
  ["extrude", "extrude(id, faces, distance) — null uses selected faces"],
  ["subdivide", "subdivide(id) — one Catmull-Clark pass"],
  ["delete", "delete(id) — remove an unlocked object with no dependents"],
  ["uv", "uv(id, 'box' or faceLoops) — [u,v] per face corner"],
  ["texture", "texture(id, imageDataURL or null, channel = 'color') — embedded PNG, JPEG or WebP"],
  ["duplicate", "duplicate(id, name, position) — independent mesh becomes $last"],
  ["exportGLB", "exportGLB() — offer a scene download after a successful run"],
  ["generate", "generate(kind, name, parameters, position) — terrain, skyline, spiral, vessel"],
  ["color", "color(id, '#RRGGBB') — assign an independent material"],
  ["clip", "clip(id, name) — start an independent animation"],
  [
    "light",
    "light(id, {light, lightColor, lightIntensity, lightAngle, lightDecay, lightDistance, position, rotation})",
  ],
  ["camera", "camera(id, {target, fov, focus, aperture, position, rotation})"],
  ["keyframe", "keyframe(id, frame, ease) — record the current transform"],
  ["primitive", "primitive(type, name, position)"],
  ["mesh", "mesh(name, flatXYZ, faces, position)"],
  ["move", "move(id, [x,y,z]) — absolute position"],
  ["rotate", "rotate(id, [x,y,z]) — radians"],
  ["scale", "scale(id, [x,y,z])"],
  ["rename", "rename(id, name)"],
  ["vertices", "vertices(id, flatXYZ) — replace positions, same count"],
  ["objects", "objects — scene snapshot including folderId, visible, locked and selected"],
  ["log", "log(value)"],
];

function vector(value: unknown): Vec3 {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
    throw Error("Expected three finite numbers.");
  return value as Vec3;
}
function label(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 128)
    throw Error("Use a name of 1–128 characters.");
  return value;
}

type Selection = { id: string; elem: Elem; selVerts: number[]; selEdges: Edge[]; selFaces: number[] };

function finish(name: string, base: MaterialAsset | undefined, patch: unknown) {
  if (!patch || typeof patch !== "object" || Array.isArray(patch) || !Object.keys(patch).length)
    throw Error("Supply material properties.");
  const mat = base ? { ...structuredClone(base), name, id: uid("mat") } : makeMaterial(name);
  if (mat.useNodes) throw Error("Switch off material nodes before editing surface properties.");
  for (const [k, v] of Object.entries(patch)) {
    if (k === "color" || k === "emission") {
      if (typeof v !== "string" || !/^#[0-9a-f]{6}$/i.test(v)) throw Error("Use #RRGGBB for " + k);
      mat[k] = v;
    } else {
      if (
        ![
          "roughness",
          "metalness",
          "opacity",
          "transmission",
          "emissionIntensity",
          "clearcoat",
          "iridescence",
          "clearcoatRoughness",
          "thickness",
          "ior",
        ].includes(k)
      )
        throw Error("Unknown material property: " + k);
      const min = k === "ior" ? 1 : 0,
        max = k === "thickness" ? 5 : k === "ior" ? 2.333 : k === "emissionIntensity" ? 10000 : 1;
      if (!Number.isFinite(v) || v < min || v > max) throw Error(k + " must be between " + min + " and " + max);
      Object.assign(mat, { [k]: v });
    }
  }
  return mat;
}

function selectionFor(mesh: PolyMesh, id: string, elem: Elem, items: unknown): Selection {
  if (!Array.isArray(items) || !["vert", "edge", "face"].includes(elem))
    throw Error("Expected vert, edge or face indices.");
  const result: Selection = { id, elem, selVerts: [], selEdges: [], selFaces: [] };
  if (elem === "edge") {
    const available = new Set(edgeList(mesh).map((e) => edgeKey(...e)));
    for (const pair of items) {
      if (
        !Array.isArray(pair) ||
        pair.length !== 2 ||
        !pair.every(Number.isInteger) ||
        !available.delete(edgeKey(pair[0], pair[1]))
      )
        throw Error("Expected distinct existing edge pairs.");
      result.selEdges.push([pair[0], pair[1]]);
    }
  } else {
    const count = elem === "vert" ? mesh.pos.length / 3 : mesh.faces.length;
    if (!items.every((i) => Number.isInteger(i) && i >= 0 && i < count))
      throw Error("Invalid " + elem + " indices.");
    result[elem === "vert" ? "selVerts" : "selFaces"] = [...new Set(items)];
  }
  return result;
}

// Validate the entire transaction on a private copy before exposing any edits.
export function scriptObjects(source: Doc, selected: string[] = []) {
  const ids = new Set(selected);
  return source.objects.map((obj) => {
    const { id, name, position, kind, geometryId, rotation, scale, folderId, visible, locked } = obj;
    const mesh = geometryId ? source.geometries[geometryId]?.mesh : undefined;
    const slots = new Set([obj.materialId, ...Object.values(obj.faceMaterials ?? {})]);
    const { pos, faces, ...attributes } = mesh ?? {};
    return {
      ...obj,
      ...attributes,
      materialSlots: [...slots].filter(Boolean),
      id,
      name,
      position,
      kind,
      rotation,
      scale,
      folderId: folderId ?? null,
      visible,
      locked,
      selected: ids.has(id),
      vertices: mesh?.pos,
      faces: mesh?.faces,
    };
  });
}

export async function runCommands(source: Doc, commands: unknown, progress?: (s: string) => void) {
  if (Array.isArray(commands) && commands.some((c) => c?.[0] === "generateLODs")) await ready;
  return applyCommands(source, commands, progress);
}
export function applyCommands(source: Doc, commands: unknown, progress?: (s: string) => void) {
  if (
    !Array.isArray(commands) ||
    commands.length > 2000 ||
    commands.filter((c) => c?.[0] !== "handle").length > 1000
  )
    throw Error("Maximum 1,000 commands per run.");
  const doc = structuredClone(source);
  const log: string[] = [],
    warnings: string[] = [];
  let previews: Views | undefined;
  let total = 0;
  let edited = false;
  let selection: Selection | undefined;
  let download = false,
    pivot = false;
  let lastId: string | undefined, mergedId: string | undefined;
  const handles = new Map<string, string>();
  function resolve(ref: unknown) {
    if (typeof ref !== "string") throw Error("Use an object ID, $last or @name.");
    ref = handles.get(ref) ?? ref;
    if (typeof ref !== "string") throw Error("Invalid reference.");
    if (ref === "$last") return doc.objects.find((o) => o.id === lastId);
    if (!ref.startsWith("@")) return doc.objects.find((o) => o.id === ref);
    const matches = doc.objects.filter((o) => o.name === ref.slice(1));
    if (matches.length !== 1) throw Error("Expected one object named " + ref.slice(1));
    return matches[0];
  }
  const rig = rigCommands(doc, resolve, log);
  const runFolder = folderCommands(doc, resolve);
  for (const [index, command] of commands.entries()) {
    if (!Array.isArray(command)) throw Error("Invalid command.");
    const [op, a, b, c, d] = command;
    if (index % 10 === 0 || index === commands.length - 1)
      progress?.("Applying " + (index + 1) + " / " + commands.length + " · " + String(op));
    try {
      if (op === "diagnose") {
        log.push(JSON.stringify(diagnostics(doc, a === true), null, 1));
        continue;
      }
      if (op === "applyTransforms") {
        if (!Array.isArray(a) || !a.length) throw Error("Pass an array of mesh IDs.");
        for (const ref of a) {
          const x = resolve(ref);
          if (!x) throw Error("Missing mesh " + ref);
          applyTransform(doc, x, b === undefined ? undefined : vector(b));
        }
        edited = true;
        continue;
      }
      if (op === "studio") {
        studioRig(doc, a);
        edited = true;
        continue;
      }
      if (op === "frameShot") {
        lastId = frameShot(
          doc,
          b ?? 1,
          a,
          c?.map((ref: string) => {
            const x = resolve(ref);
            if (!x) throw Error("Missing subject.");
            return x.id;
          }),
        );
        edited = true;
        continue;
      }
      if (op === "handle") {
        if (!lastId || typeof a !== "string" || !/^#new[0-9]+$/.test(a)) throw Error("Missing new object.");
        handles.set(a, lastId);
        continue;
      }
      if (rigMethods.some(([key]) => key === op)) {
        const made = rig.run(op, a, b, c, d);
        if (made) lastId = made;
        if (!(op === "convertMotion" && c?.preview) && !(op === "clips" && b === "sample")) edited = true;
        continue;
      }
      if (op === "renderViews") {
        if (previews || !a || Array.isArray(a) || typeof a !== "object")
          throw Error("Use one renderViews options object per run.");
        previews = { ...a };
        if (a.compareLOD !== undefined) {
          const source = resolve(a.compareLOD);
          if (!source) throw Error("Unknown comparison object.");
          previews!.compareLOD = source.id;
        }
        if (a.selection) {
          if (!Array.isArray(a.selection)) throw Error("Pass object references as an array.");
          previews!.selection = a.selection.map((ref: unknown) => {
            const o = resolve(ref);
            if (!o?.geometryId) throw Error("Select visible meshes for framing.");
            return o.id;
          });
        }
        continue;
      }
      if (op === "environment") {
        setEnvironment(doc, a);
        edited = true;
        continue;
      }
      if (op === "exportGLB") {
        download = true;
        continue;
      }
      if (op === "log") {
        log.push(JSON.stringify(a).slice(0, 2000));
        continue;
      }
      if (op !== "select") edited = true;
      if (folderMethods.some(([key]) => key === op)) {
        runFolder(op, a, b);
        continue;
      }
      if (op === "mergeMeshes") {
        if (!Array.isArray(a) || a.length < 2) throw Error("Choose at least two meshes.");
        const ids = a.map((ref) => {
          const o = resolve(ref);
          if (!o?.geometryId) throw Error("Expected a mesh for " + String(ref));
          return o.id;
        });
        const active = b === undefined ? ids[0] : resolve(b)?.id;
        if (!active || !ids.includes(active)) throw Error("The active mesh must be in the merge list.");
        if (new Set(ids).size !== ids.length) throw Error("Choose distinct meshes.");
        lastId = mergedId = c
          ? mergeCopy(
              doc,
              ids.map((id) => resolve(id)!),
              c,
            )
          : mergeMeshes(doc, ids, active);
        selection = undefined;
        continue;
      }
      if (op === "generate") {
        if (typeof a !== "string" || !Object.hasOwn(recipes, a)) throw Error("Unknown generator.");
        const kind = a as Kind;
        const recipe = { ...recipes[kind], kind };
        for (const [field, value] of Object.entries(c ?? {})) {
          if (!Object.hasOwn(recipes[kind], field) || typeof value !== "number" || !Number.isFinite(value))
            throw Error("Invalid generator parameter.");
          Object.assign(recipe, { [field]: value });
        }
        total += generate(recipe).pos.length / 3;
        if (total > 400000) throw Error("Too many generated vertices.");
        addGenerated(doc, kind);
        const made = doc.objects.shift()!;
        made.name = label(b);
        made.modifiers[0].recipe = recipe;
        made.position = vector(d ?? doc.cursor);
        doc.objects.push(made);
        lastId = made.id;
        continue;
      }
      if (op === "primitive" || op === "mesh" || op === "loft" || op === "sweep") {
        const surface = op === "loft" || op === "sweep" ? buildSurface(op, a, b, c) : undefined;
        const primitive = op === "primitive";
        if (
          primitive &&
          !["cube", "sphere", "plane", "torus", "cone", "capsule", "cylinder", "rounded"].includes(a)
        )
          throw Error("Unknown primitive.");
        const spec = primitive ? defaultSpec(a as PrimitiveSpec["type"]) : null;
        const mesh: PolyMesh = surface?.mesh ?? (spec ? meshFromSpec(spec) : { pos: b, faces: c });
        const error = validateMesh(mesh);
        if (error || !mesh.faces.length) throw Error(error || "Mesh needs faces.");
        total += mesh.pos.length / 3;
        if (total > 400000) throw Error("Too many generated vertices.");
        const geometryId = uid("geo");
        doc.geometries[geometryId] = { mesh, rev: 1 };
        doc.objects.push({
          id: uid("obj"),
          name: label(surface ? (surface.options.name ?? op) : primitive ? b : a),
          position: vector((surface ? surface.options.position : primitive ? c : d) ?? [0, 0, 0]),
          kind: "mesh",
          parentId: null,
          scale: [1, 1, 1],
          rotation: [0, 0, 0],
          geometryId,
          visible: true,
          locked: false,
          smooth: surface ? (surface.options.smooth ?? true) : false,
          primitive: spec,
          modifiers: [],
          keyframes: [],
          materialId: doc.materials[0]?.id,
        });
        lastId = doc.objects.at(-1)!.id;
        continue;
      }
      if (op === "pivot") {
        doc.cursor = vector(a);
        pivot = true;
        continue;
      }
      if (op === "group") {
        if (!Array.isArray(a) || !a.length || (c !== undefined && typeof c !== "boolean"))
          throw Error("Choose objects and a keep-world flag.");
        const members = a.map(resolve);
        const id = uid("obj");
        doc.objects.push({
          id,
          name: label(b),
          kind: "empty",
          position: [0, 0, 0],
          scale: [1, 1, 1],
          rotation: [0, 0, 0],
          parentId: null,
          visible: true,
          locked: false,
          smooth: false,
          modifiers: [],
          keyframes: [],
        });
        lastId = id;
        for (const member of members) {
          if (!member) throw Error("Missing group member.");
          reparent(doc, member, id, c ?? true);
        }
        continue;
      }
      const obj = resolve(a);
      if (obj && op === "generateLODs") {
        let mesh;
        try {
          mesh = lodSource(doc, obj);
        } catch (e) {
          warnings.push(obj.name + " skipped: " + (e as Error).message);
          continue;
        }
        const { levels, warnings: limits } = reduceLevels(
          mesh,
          b?.levels ?? [1, 0.65, 0.3, 0.1],
          obj.faceMaterials,
        );
        warnings.push(...limits.map((text) => obj.name + ": " + text));
        total += levels.reduce((n, m) => n + m.pos.length / 3, 0);
        if (total > 400000) throw Error("Too many generated vertices.");
        if (levels.length) {
          const start = doc.objects.length;
          installLevels(doc, obj, levels);
          for (const [i, l] of levels.entries())
            log.push(
              doc.objects[start + i].name +
                " · " +
                l.before +
                " → " +
                l.faces.length +
                " triangles (" +
                ((100 * l.faces.length) / l.before!).toFixed(1) +
                "% kept)",
            );
        }
        continue;
      }
      if (!obj || obj.locked) throw Error("Missing or locked object.");
      switch (op) {
        case "geometry":
          geometry(doc, obj, b, c ?? {});
          break;
        case "edgeLoop": {
          const mesh = doc.geometries[obj.geometryId!].mesh;
          selection = selectionFor(mesh, obj.id, "edge", loop(mesh, b));
          break;
        }
        case "bakePattern":
          bakePattern(doc, obj);
          break;
        case "surface": {
          if (!obj.geometryId) throw Error("Choose a mesh.");
          const matches = doc.materials.filter((m) => m.name === b || m.id === b);
          if (matches.length > 1) throw Error("Ambiguous material name. Use an ID.");
          let mat = matches[0];
          if (c) {
            const { pattern, ...patch } = c;
            const next = Object.keys(patch).length
              ? finish(mat?.name ?? label(b), mat, patch)
              : (mat ?? makeMaterial(label(b)));
            if (pattern) {
              if (!["checker", "noise", "rings", "gradient", "wave"].includes(pattern.type))
                throw Error("Unknown pattern.");
              const out = next.nodes.find((n) => n.type === "output")!;
              const input = {
                id: uid("node"),
                type: pattern.type,
                x: 0,
                y: 0,
                colorA: pattern.colorA,
                colorB: pattern.colorB,
                scale: pattern.scale,
              };
              next.nodes = [input, out];
              next.links = [{ id: uid("link"), from: input.id, to: out.id, input: "color" }];
              next.useNodes = true;
            }
            if (mat) Object.assign(mat, { ...next, id: mat.id });
            else doc.materials.push((mat = next));
          }
          if (!mat) throw Error("Missing material. Give surface settings to create one.");
          if (d) assignFaces(doc, obj, d, mat.id);
          else obj.materialId = mat.id;
          break;
        }
        case "useLOD":
          useLOD(doc, obj, b);
          break;
        case "parent": {
          const parent = b === null ? null : resolve(b);
          if (parent === undefined || (c !== undefined && typeof c !== "boolean"))
            throw Error("Check parent and keep-world flag.");
          reparent(doc, obj, parent?.id ?? null, c ?? true);
          break;
        }
        case "origin":
          setOrigin(doc, obj, vector(b));
          break;
        case "finish": {
          const faces = b ?? (selection?.id === obj.id ? selection.selFaces : []);
          const mat =
            c === null
              ? null
              : finish(
                  obj.name + " faces",
                  doc.materials.find((m) => m.id === obj.materialId),
                  c,
                );
          if (mat) doc.materials.push(mat);
          assignFaces(doc, obj, faces, mat?.id);
          break;
        }
        case "boolean":
        case "modifier": {
          const options = op === "boolean" ? { targetId: b, operation: c ?? "difference" } : d;
          if (options?.targetId !== undefined) options.targetId = resolve(options.targetId)?.id;
          total += stack(doc, obj, op === "boolean" ? "add" : b, op === "boolean" ? "boolean" : c, options);
          if (total > 400000) throw Error("Stack exceeds the run budget.");
          if (b === "apply" && selection?.id === obj.id) selection = undefined;
          break;
        }
        case "delete":
          removeObject(doc, obj);
          if (selection?.id === obj.id) selection = undefined;
          if (mergedId === obj.id) mergedId = undefined;
          if (lastId === obj.id) lastId = undefined;
          break;
        case "uv":
          assignUV(doc, obj, b);
          break;
        case "texture":
          assignTexture(doc, obj, b, c);
          break;
        case "duplicate": {
          const geo = obj.geometryId && doc.geometries[obj.geometryId];
          if (!geo) throw Error("Choose a mesh to duplicate.");
          total += geo.mesh.pos.length / 3;
          if (total > 400000) throw Error("Too many generated vertices.");
          const copy = structuredClone(obj);
          copy.id = uid("obj");
          if (copy.metadata?.lumenLODSource) {
            for (const field of ["lumenLODSource", "lumenLevel", "lumenBefore", "lumenTarget"])
              delete copy.metadata[field];
          }
          copy.geometryId = uid("geo");
          copy.modifiers.forEach((m) => (m.id = uid("mod")));
          copy.name = label(b);
          if (c !== undefined) copy.position = vector(c);
          doc.geometries[copy.geometryId] = structuredClone(geo);
          doc.objects.push(copy);
          lastId = copy.id;
          break;
        }
        case "material": {
          if (!obj.geometryId) throw Error("Choose a mesh.");
          const mat = finish(
            obj.name,
            doc.materials.find((m) => m.id === obj.materialId),
            b,
          );
          doc.materials.push(mat);
          obj.materialId = mat.id;
          break;
        }
        case "select":
        case "bevel":
        case "subdivide":
        case "extrude": {
          const geo = obj.geometryId && doc.geometries[obj.geometryId];
          if (!geo) throw Error("Choose a mesh.");
          const mesh = geo.mesh;
          if (op === "select") {
            selection = selectionFor(mesh, obj.id, b, c);
            break;
          }
          if (
            obj.faceMaterials ||
            obj.cache ||
            obj.shapes?.length ||
            obj.skin ||
            obj.jointBinding ||
            geo.detail ||
            geo.layers?.length ||
            obj.modifiers.some((m) => m.recipe)
          )
            throw Error("Convert generators and clear bindings, shape keys, caches and sculpt detail first.");
          const active = selection?.id === obj.id ? selection : undefined;
          let result: PolyMesh;
          if (op === "bevel") {
            if (
              c !== undefined &&
              (!c ||
                typeof c !== "object" ||
                Array.isArray(c) ||
                Object.keys(c).some((k) => !Object.hasOwn(initialBevel, k)))
            )
              throw Error("Expected width, segments and profile.");
            result = bevelEdges(mesh, b ?? active?.selEdges ?? [], { ...initialBevel, ...c });
          } else {
            if (mesh.uvs || mesh.seams?.length || mesh.mask)
              throw Error("This operation requires a mesh without UVs, seams or masks.");
            if (op === "subdivide") {
              if (mesh.faces.reduce((n, f) => n + f.length, 0) > 400000)
                throw Error("Subdivision exceeds the geometry budget.");
              result = catmullClark(mesh);
            } else {
              const faces = selectionFor(mesh, obj.id, "face", b ?? active?.selFaces).selFaces;
              if (!faces.length || !Number.isFinite(c) || !c)
                throw Error("Select faces and use a nonzero extrusion distance.");
              result = extrudeFaces(mesh, faces, c);
            }
          }
          const error = validateMesh(result);
          if (error) throw Error(error);
          total += result.pos.length / 3;
          if (total > 400000) throw Error("Too many generated vertices.");
          const id = uid("geo");
          doc.geometries[id] = { mesh: result, rev: geo.rev + 1 };
          if (!doc.objects.some((other) => other !== obj && other.geometryId === obj.geometryId))
            delete doc.geometries[obj.geometryId!];
          obj.geometryId = id;
          obj.primitive = null;
          if (active) selection = undefined;
          break;
        }
        case "color": {
          if (!obj.geometryId || typeof b !== "string" || !/^#[0-9a-f]{6}$/i.test(b))
            throw Error("Choose a mesh and a hex color.");
          const mat = makeMaterial(obj.name, { color: b });
          doc.materials.push(mat);
          obj.materialId = mat.id;
          break;
        }
        case "clip":
          newClip(obj, label(b), []);
          break;
        case "camera":
        case "light":
          configureShot(obj, op, b);
          break;
        case "keyframe":
          if (!Number.isInteger(b) || b < 1 || b > 100000) throw Error("Use a positive whole frame up to 100000.");
          if (
            c !== undefined &&
            !(
              ["smooth", "linear", "constant"].includes(c) ||
              (Array.isArray(c) && c.length === 2 && c.every(Number.isFinite))
            )
          )
            throw Error("Invalid easing.");
          obj.keyframes = upsertKey(obj.keyframes, {
            ...(c !== undefined ? { ease: c } : {}),
            frame: b,
            position: [...obj.position],
            rotation: [...obj.rotation],
            scale: [...obj.scale],
          });
          doc.settings.frameEnd = Math.max(doc.settings.frameEnd, b);
          break;
        case "move":
          obj.position = vector(b);
          break;
        case "rotate":
          obj.rotation = vector(b);
          break;
        case "scale":
          obj.scale = vector(b);
          break;
        case "rename":
          obj.name = label(b);
          break;
        case "vertices": {
          if (obj.cache || obj.modifiers.some((m) => m.recipe))
            throw Error("Clear the simulation or convert the generator before editing vertices.");
          const geo = obj.geometryId && doc.geometries[obj.geometryId];
          if (!geo || !Array.isArray(b) || b.length !== geo.mesh.pos.length || !b.every(Number.isFinite))
            throw Error("Expected matching vertex positions.");
          if (geo.detail || geo.layers?.length) throw Error("Commit sculpt detail or merge layers first.");
          const id = uid("geo");
          doc.geometries[id] = { mesh: { ...geo.mesh, pos: b }, rev: geo.rev + 1 };
          if (!doc.objects.some((other) => other !== obj && other.geometryId === obj.geometryId))
            delete doc.geometries[obj.geometryId!];
          obj.geometryId = id;
          obj.primitive = null;
          break;
        }
        default:
          throw Error("Unknown operation.");
      }
    } catch (e) {
      const target =
        doc.objects.find((o) => o.id === a)?.name ??
        (a === "$last" ? resolve("$last")?.name : typeof a === "string" ? a : "");
      throw Error(
        ("sourceLine" in command ? "Line " + command.sourceLine + " · " : "") +
          "Command " +
          (index + 1) +
          " · " +
          op +
          (target ? " · " + target : "") +
          " — " +
          (e as Error).message,
      );
    }
  }
  return { doc, log, edited, selection, download, pivot, mergedId, previews, playback: rig.playback, warnings };
}
