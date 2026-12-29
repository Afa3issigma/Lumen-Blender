import { validateMesh, type PolyMesh } from "./mesh";
import { meshFromSpec, defaultSpec } from "./primitives";
import { uid, type Doc, type Vec3, type PrimitiveSpec } from "./types";

export const methods = [
  ["primitive", "primitive(type, name, position)"],
  ["mesh", "mesh(name, flatXYZ, faces, position)"],
  ["move", "move(id, [x,y,z]) — absolute position"],
  ["rotate", "rotate(id, [x,y,z]) — radians"],
  ["scale", "scale(id, [x,y,z])"],
  ["rename", "rename(id, name)"],
  ["vertices", "vertices(id, flatXYZ) — replace positions, same count"],
  ["objects", "objects — scene snapshot with id, name, selected and position"],
  ["log", "log(value)"],
];

function vector(value: unknown): Vec3 {
  if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
    throw Error("Expected three finite numbers.");
  return value as Vec3;
}
function label(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 128) throw Error("Use a name of 1–128 characters.");
  return value;
}

// Validate the entire transaction on a private copy before exposing any edits.
export function applyCommands(source: Doc, commands: unknown) {
  if (!Array.isArray(commands) || commands.length > 1000) throw Error("Maximum 1,000 commands per run.");
  const doc = structuredClone(source);
  const log: string[] = [];
  let total = 0;
  let edited = false;
  for (const command of commands) {
    if (!Array.isArray(command)) throw Error("Invalid command.");
    const [op, a, b, c, d] = command;
    if (op === "log") {
      log.push(JSON.stringify(a).slice(0, 2000));
      continue;
    }
    edited = true;
    if (op === "primitive" || op === "mesh") {
      const primitive = op === "primitive";
      if (primitive && !["cube", "sphere", "plane", "torus", "cone", "capsule", "cylinder", "rounded"].includes(a))
        throw Error("Unknown primitive.");
      const spec = primitive ? defaultSpec(a as PrimitiveSpec["type"]) : null;
      const mesh: PolyMesh = spec ? meshFromSpec(spec) : { pos: b, faces: c };
      const error = validateMesh(mesh);
      if (error || !mesh.faces.length) throw Error(error || "Mesh needs faces.");
      total += mesh.pos.length / 3;
      if (total > 400000) throw Error("Too many generated vertices.");
      const geometryId = uid("geo");
      doc.geometries[geometryId] = { mesh, rev: 1 };
      doc.objects.push({
        id: uid("obj"),
        name: label(primitive ? b : a),
        position: vector((primitive ? c : d) ?? [0, 0, 0]),
        kind: "mesh",
        parentId: null,
        scale: [1, 1, 1],
        rotation: [0, 0, 0],
        geometryId,
        visible: true,
        locked: false,
        smooth: false,
        primitive: spec,
        modifiers: [],
        keyframes: [],
        materialId: doc.materials[0]?.id,
      });
      continue;
    }
    const obj = doc.objects.find((o) => o.id === a);
    if (!obj || obj.locked) throw Error("Missing or locked object.");
    switch (op) {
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
        const geo = obj.geometryId && doc.geometries[obj.geometryId];
        if (!geo || !Array.isArray(b) || b.length !== geo.mesh.pos.length || !b.every(Number.isFinite))
          throw Error("Expected matching vertex positions.");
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
  }
  return { doc, log, edited };
}
