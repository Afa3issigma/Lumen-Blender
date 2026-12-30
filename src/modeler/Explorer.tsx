import { useShallow } from "zustand/react/shallow";
import { memo, useState, useMemo, type DragEvent, type ReactNode } from "react";
import {
  Box,
  FolderClosed,
  FolderOpen,
  FolderPlus,
  ChevronRight,
  ChevronDown,
  Lightbulb,
  Camera,
  Bone,
  Axis3D,
  Eye,
  EyeOff,
  Lock,
  LockOpen,
  Pencil,
  FolderMinus,
  Combine,
  Search,
  ChevronsDownUp,
} from "lucide-react";
import { useLumen } from "./store";
import { uid, type SceneObject } from "./types";
import { moveFolder, moveObjects, removeFolder, treeIndex } from "./sceneTree";
import { reparent } from "./arrangement";

const icons = { mesh: Box, light: Lightbulb, camera: Camera, armature: Bone, empty: Axis3D };
const mime = "application/x-lumen-tree";
export const Explorer = memo(function Explorer() {
  const s = useLumen(
      useShallow(({ doc, revision, activeId, selectedIds, isolated, patchUi, setError, editTree, joinSelected }) => ({
        doc,
        revision,
        activeId,
        selectedIds,
        isolated,
        patchUi,
        setError,
        editTree,
        joinSelected,
      })),
    ),
    [query, search] = useState(""),
    [filter, choose] = useState(""),
    [closed, fold] = useState(new Set<string>()),
    [editing, edit] = useState(""),
    [over, hover] = useState("");
  const tree = useMemo(() => treeIndex(s.doc, query, filter), [s.doc, s.revision, query, filter]);
  const selected = new Set(s.selectedIds),
    ids = tree.results.map((o) => o.id);
  function select(list: string[], id: string | null = list[0] ?? null) {
    s.patchUi({ selectedIds: list, activeId: id, mode: "object", selVerts: [], selEdges: [], selFaces: [] });
  }
  function expand(id: string) {
    fold((prev) => {
      const n = new Set(prev);
      n.delete(id);
      return n;
    });
  }
  const selectedFolders = new Set(s.selectedIds.map((id) => tree.objects.get(id)?.folderId));
  function moveSelection(folderId: string | null) {
    s.editTree((d) => moveObjects(d, s.selectedIds, folderId), "Moved selection.");
    if (folderId) expand(folderId);
  }
  function add(parentId: string | null) {
    const id = uid("folder");
    const names = new Set(s.doc.folders?.map((f) => f.name));
    let name = "Folder";
    for (let n = 2; names.has(name); n++) name = "Folder " + n;
    s.editTree((d) => {
      (d.folders ??= []).push({ id, name, parentId });
    }, "Created folder.");
    search("");
    choose("");
    if (parentId) expand(parentId);
    edit(id);
  }
  function drop(id: string, folder: boolean) {
    const target = id || "root";
    return {
      onDragOver: (e: DragEvent) => {
        if (e.dataTransfer.types.includes(mime)) {
          e.preventDefault();
          hover(target);
        }
      },
      onDragLeave: () => hover(""),
      onDrop: (e: DragEvent) => {
        const source = e.dataTransfer.getData(mime);
        if (!source) return;
        e.preventDefault();
        e.stopPropagation();
        hover("");
        const isFolder = tree.folders.has(source);
        const list = selected.has(source) ? s.selectedIds : [source];
        if (isFolder && !folder) {
          s.setError("Drop a folder onto Scene or another folder.");
          return;
        }
        s.editTree(
          (d) => {
            if (isFolder) moveFolder(d, source, id || null);
            else if (folder) moveObjects(d, list, id || null);
            else for (const obj of d.objects) if (list.includes(obj.id)) reparent(d, obj, id, true);
          },
          folder ? "Updated folder." : "Parented with world transforms preserved.",
        );
        expand(id);
      },
    };
  }
  function controls(rows: SceneObject[]) {
    const visible = rows.some((o) => o.visible),
      locked = rows.length > 0 && rows.every((o) => o.locked);
    function toggle(field: "visible" | "locked", value: boolean) {
      const which = new Set(rows.map((o) => o.id));
      s.editTree(
        (d) => {
          for (const o of d.objects) if (which.has(o.id)) o[field] = value;
        },
        "Updated " + rows.length + " objects.",
      );
    }
    return (
      <>
        <button title={visible ? "Hide" : "Show"} disabled={!rows.length} onClick={() => toggle("visible", !visible)}>
          {visible ? <Eye /> : <EyeOff />}
        </button>
        <button title={locked ? "Unlock" : "Lock"} disabled={!rows.length} onClick={() => toggle("locked", !locked)}>
          {locked ? <Lock /> : <LockOpen />}
        </button>
      </>
    );
  }
  function branch(parent = "", level = 0): ReactNode {
    return tree.children.get(parent)?.map((row) => {
      const { id, name } = row;
      if (!tree.matched.has(id)) return null;
      const folder = !("kind" in row),
        rows = folder ? (tree.members.get(id) ?? []) : [row];
      const open = !closed.has(id) || !!query || !!filter,
        has = tree.children.has(id);
      const Icon = folder ? (open ? FolderOpen : FolderClosed) : icons[row.kind];
      const linked = !folder && row.parentId && row.parentId !== parent ? tree.objects.get(row.parentId)?.name : null;
      return (
        <div key={id}>
          <div
            className={`ex-row ${folder ? "ex-folder" : ""} ${selected.has(id) ? "chosen" : ""} ${s.activeId === id ? "active" : ""} ${over === id ? "target" : ""}`}
            style={{ paddingLeft: Math.min(70, level * 13) + 2 }}
            draggable={editing !== id}
            onDragStart={(e) => e.dataTransfer.setData(mime, id)}
            onDragEnd={() => hover("")}
            {...drop(id, folder)}
          >
            <button
              title={open ? "Collapse" : "Expand"}
              disabled={!has}
              onClick={() => (open ? fold(new Set(closed).add(id)) : expand(id))}
            >
              {has && (open ? <ChevronDown /> : <ChevronRight />)}
            </button>
            <Icon />
            {editing === id ? (
              <input
                className="lm-field"
                defaultValue={name}
                maxLength={100}
                autoFocus
                onFocus={(e) => e.target.select()}
                aria-label="Rename"
                onKeyDown={(e) => {
                  if (e.key === "Escape") {
                    e.currentTarget.value = name;
                    e.currentTarget.blur();
                  }
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                onBlur={(e) => {
                  const value = e.target.value.trim();
                  edit("");
                  if (value && value !== name)
                    s.editTree(
                      (d) => {
                        const item = (folder ? d.folders : d.objects)?.find((x) => x.id === id);
                        if (item) item.name = value;
                      },
                      "Renamed " + name + ".",
                    );
                }}
              />
            ) : (
              <button
                className="ex-label"
                title={
                  name + (folder ? " · select contents" : " · " + row.kind) + (linked ? " · parent: " + linked : "")
                }
                onDoubleClick={() => edit(id)}
                onClick={(e) => {
                  const items = rows.map((o) => o.id);
                  if (e.shiftKey || e.ctrlKey || e.metaKey) {
                    const all = items.every((i) => selected.has(i));
                    for (const i of items)
                      if (all) selected.delete(i);
                      else selected.add(i);
                    const list = [...selected];
                    select(list, list.at(-1) ?? null);
                  } else select(items);
                }}
              >
                {name}
                {linked && <small> ↳ {linked}</small>}
              </button>
            )}
            {folder && <small>{rows.length}</small>}
            {folder && selected.size > 0 && editing !== id && (
              <button
                className="ex-move"
                aria-label={`Move here — ${name}`}
                disabled={selectedFolders.size === 1 && selectedFolders.has(id)}
                onClick={() => moveSelection(id)}
              >
                Move here
              </button>
            )}
            <button className="ex-action" title="Rename" onClick={() => edit(id)}>
              <Pencil />
            </button>
            {folder && (
              <>
                <button title="New subfolder" onClick={() => add(id)}>
                  <FolderPlus />
                </button>
                <button
                  className="ex-action"
                  title="Remove folder, keep contents"
                  onClick={() => s.editTree((d) => removeFolder(d, id), "Removed folder. Contents kept.")}
                >
                  <FolderMinus />
                </button>
              </>
            )}
            {controls(rows)}
          </div>
          {has && open && branch(id, level + 1)}
        </div>
      );
    });
  }
  return (
    <section className="explorer" aria-label="Scene Explorer">
      <div className={"ex-row ex-root " + (over === "root" ? "target" : "")} {...drop("", true)}>
        <strong>Scene</strong>
        <small>{s.doc.objects.length} objects</small>
        {Array.from(selectedFolders).some(Boolean) && (
          <button className="ex-move" aria-label="Move here — Scene" onClick={() => moveSelection(null)}>
            Move here
          </button>
        )}
        <button
          title="Collapse or expand all"
          onClick={() => fold(closed.size ? new Set() : new Set([...tree.children.keys()].filter(Boolean)))}
        >
          <ChevronsDownUp />
        </button>
        <button title="New folder" onClick={() => add(null)}>
          <FolderPlus />
        </button>
      </div>
      <div className="ex-search">
        <Search />
        <input
          aria-label="Search scene"
          placeholder="Search scene"
          value={query}
          onChange={(e) => search(e.target.value)}
        />
        <select aria-label="Filter objects" value={filter} onChange={(e) => choose(e.target.value)}>
          <option value="">All types</option>
          {[...Object.keys(icons), "hidden", "locked"].map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </div>
      <div className="ex-tree">
        {branch()}
        {!tree.matched.size && <p className="lm-muted">No matching objects</p>}
      </div>
      <div className="ex-bar">
        <button className="lm-chip" disabled={!ids.length} onClick={() => select(ids)}>
          Select results
        </button>
        <button
          className="lm-chip"
          disabled={!ids.length && !s.isolated}
          onClick={() => s.patchUi({ isolated: s.isolated ? null : ids })}
        >
          {s.isolated ? "Exit isolation" : "Isolate results"}
        </button>
      </div>
      <div className="ex-bar">
        <span>{selected.size} selected</span>
        <button
          className="lm-chip"
          disabled={selected.size < 2}
          title="Ctrl+J · combine static meshes using active shading"
          onClick={s.joinSelected}
        >
          <Combine /> Merge meshes
        </button>
      </div>
      <details>
        <summary>Organize objects</summary>
        <p>
          Select an object, then tap Move here beside a folder. Shift-click to select several. Drag to Scene to move out. Drop onto an object to parent.
          Double-click to rename. Folder controls change all contents.
        </p>
        <select
          className="lm-field"
          aria-label="Move selection"
          disabled={!selected.size}
          value=""
          onChange={(e) => {
            const dest = e.target.value;
            moveSelection(dest === "root" ? null : dest);
          }}
        >
          <option value="" disabled>
            Move selection to…
          </option>
          <option value="root">Scene</option>
          {s.doc.folders?.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button
          className="lm-chip"
          disabled={!selected.size}
          onClick={() =>
            s.editTree((d) => {
              for (const o of d.objects) if (selected.has(o.id) && o.parentId) reparent(d, o, null, true);
            }, "Unparented selection.")
          }
        >
          Unparent selection
        </button>
      </details>
    </section>
  );
});
