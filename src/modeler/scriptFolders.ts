import { folderPath, moveFolder, moveObjects, removeFolder } from "./sceneTree";
import { uid, type Doc, type SceneObject } from "./types";

export const folderMethods = [
  ["createFolder", "createFolder(name, parent = null) — create a folder, then use $lastFolder"],
  ["renameFolder", "renameFolder(folder, name)"],
  ["moveFolder", "moveFolder(folder, parentOrNull) — null moves to Scene"],
  ["moveToFolder", "moveToFolder(objectOrList, folderOrNull) — preserve transforms"],
  ["setFolderVisible", "setFolderVisible(folder, visible) — include current descendants"],
  ["setFolderLocked", "setFolderLocked(folder, locked) — include current descendants"],
  ["removeFolder", "removeFolder(folder) — keep contents in the parent"],
];

export function folderCommands(doc: Doc, resolve: (ref: unknown) => SceneObject | undefined) {
  let last: string | undefined;
  function folder(ref: unknown) {
    if (typeof ref !== "string") throw Error("Use a folder ID, @name or $lastFolder.");
    const matches = doc.folders?.filter((f) =>
      ref.startsWith("@") ? f.name === ref.slice(1) : f.id === (ref === "$lastFolder" ? last : ref),
    );
    if (matches?.length !== 1) throw Error("Expected one folder for " + ref + ". Use a unique name or folder ID.");
    return matches[0];
  }
  function name(value: unknown) {
    if (typeof value !== "string" || !value.trim() || value.trim().length > 100)
      throw Error("Use a folder name of 1–100 characters.");
    return value.trim();
  }
  function parent(ref: unknown) {
    return ref === null ? null : folder(ref).id;
  }
  return (op: string, a: unknown, b: unknown) => {
    switch (op) {
      case "createFolder": {
        const parentId = b === undefined ? null : parent(b);
        if (folderPath(doc, parentId).length >= 64) throw Error("Folder depth limit reached.");
        last = uid("folder");
        (doc.folders ??= []).push({ id: last, name: name(a), parentId });
        break;
      }
      case "renameFolder":
        folder(a).name = name(b);
        break;
      case "moveFolder":
        moveFolder(doc, folder(a).id, parent(b));
        break;
      case "removeFolder":
        removeFolder(doc, folder(a).id);
        break;
      case "moveToFolder": {
        const refs = Array.isArray(a) ? a : [a];
        if (!refs.length) throw Error("Choose objects to move.");
        const ids = refs.map((ref) => {
          const obj = resolve(ref);
          if (!obj) throw Error("Missing object " + String(ref));
          return obj.id;
        });
        moveObjects(doc, ids, parent(b));
        break;
      }
      case "setFolderVisible":
      case "setFolderLocked": {
        const target = folder(a);
        if (typeof b !== "boolean") throw Error("Use true or false.");
        const map = new Map(doc.folders!.map((f) => [f.id, f]));
        const inside = new Set(
          doc.folders!.filter((f) => folderPath(doc, f.id, map).includes(target)).map((f) => f.id),
        );
        for (const o of doc.objects)
          if (o.folderId && inside.has(o.folderId)) o[op === "setFolderVisible" ? "visible" : "locked"] = b;
        break;
      }
      default:
        throw Error("Unknown folder command.");
    }
  };
}
