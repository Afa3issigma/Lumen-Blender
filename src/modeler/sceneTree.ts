import { uid, type Doc, type SceneObject } from "./types";
export type Folder = { id: string; name: string; parentId: string | null };
export function prepareFolders(doc: Doc) {
  if (!doc.folders && !doc.objects.some((o) => o.collection || o.folderId)) return;
  const folders = (doc.folders ??= []);
  const objectIds = new Set(doc.objects.map((o) => o.id));
  if (folders.some((f) => objectIds.has(f.id))) throw Error("Folder and object IDs must be distinct.");
  const map = new Map(folders.map((f) => [f.id, f]));
  if (map.size !== folders.length) throw Error("Duplicate folder ID.");
  for (const f of folders) {
    if (!f.id || !f.name?.trim() || (!map.has(f.parentId ?? "") && f.parentId !== null)) throw Error("Invalid folder.");
    folderPath(doc, f.id, map);
  }
  const legacy = new Map(folders.filter((f) => !f.parentId).map((f) => [f.name, f.id]));
  for (const o of doc.objects) {
    if (o.folderId && !map.has(o.folderId)) delete o.folderId;
    if (o.collection && !o.folderId) {
      const name = o.collection;
      if (!legacy.has(name)) {
        const id = uid("folder");
        folders.push({ name, id, parentId: null });
        legacy.set(name, id);
      }
      o.folderId = legacy.get(name);
      delete o.collection;
    }
  }
}
export function folderPath(doc: Doc, id?: string | null, byId = new Map(doc.folders?.map((f) => [f.id, f]))) {
  const path: Folder[] = [];
  while (id) {
    const f = byId.get(id);
    if (!f) throw Error("Missing folder.");
    if (path.includes(f) || path.length >= 64) throw Error("Folder cycle or more than 64 levels.");
    path.push(f);
    id = f.parentId;
  }
  return path;
}
export function moveFolder(doc: Doc, id: string, parentId: string | null) {
  const folder = doc.folders?.find((f) => f.id === id);
  if (!folder || folderPath(doc, parentId).includes(folder)) throw Error("Cannot move a folder inside itself.");
  folder.parentId = parentId;
  prepareFolders(doc);
}
export function moveObjects(doc: Doc, ids: string[], folderId: string | null) {
  folderPath(doc, folderId);
  const chosen = new Set(ids);
  for (const o of doc.objects)
    if (chosen.has(o.id)) {
      o.folderId = folderId ?? undefined;
      delete o.collection;
    }
}
export function removeFolder(doc: Doc, id: string) {
  const folder = doc.folders?.find((f) => f.id === id);
  if (!folder) throw Error("Missing folder.");
  for (const f of doc.folders!) if (f.parentId === id) f.parentId = folder.parentId;
  for (const o of doc.objects) if (o.folderId === id) o.folderId = folder.parentId ?? undefined;
  doc.folders = doc.folders!.filter((f) => f !== folder);
}
export function treeIndex(doc: Doc, search: string, filter: string) {
  const folders = new Map(doc.folders?.map((f) => [f.id, f]));
  const objects = new Map(doc.objects.map((o) => [o.id, o]));
  const children = new Map<string, (SceneObject | Folder)[]>(),
    members = new Map<string, SceneObject[]>();
  const matched = new Set<string>(),
    results: SceneObject[] = [];
  const query = search.trim().toLowerCase();
  function append(parent: string, row: SceneObject | Folder) {
    if (!children.has(parent)) children.set(parent, []);
    children.get(parent)!.push(row);
  }
  const paths = new Map<string, Folder[]>();
  for (const f of folders.values()) {
    append(f.parentId ?? "", f);
    const path = folderPath(doc, f.id, folders);
    paths.set(f.id, path);
    if (!filter && f.name.toLowerCase().includes(query)) for (const a of path) matched.add(a.id);
  }
  for (const o of doc.objects) {
    const parent = objects.get(o.parentId ?? "");
    append(parent && parent.folderId === o.folderId ? parent.id : folders.has(o.folderId ?? "") ? o.folderId! : "", o);
    const path = paths.get(o.folderId ?? "") ?? [];
    for (const f of path) {
      if (!members.has(f.id)) members.set(f.id, []);
      members.get(f.id)!.push(o);
    }
    if (filter && !(filter === "hidden" ? !o.visible : filter === "locked" ? o.locked : o.kind === filter)) continue;
    if (query && ![o.name, o.kind, ...path.map((f) => f.name)].some((n) => n.toLowerCase().includes(query))) continue;
    results.push(o);
    for (const f of path) matched.add(f.id);
    let node: SceneObject | undefined = o;
    while (node && !matched.has(node.id) && node.folderId === o.folderId) {
      matched.add(node.id);
      node = objects.get(node.parentId ?? "");
    }
  }
  return { children, members, matched, results, objects, folders };
}
