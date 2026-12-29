import {WeightEditor} from "./WeightEditor";
import {History, Inspector} from "./ProjectTools";
import {serializeDoc} from "./io";
import { version } from "../../package.json";
import { lazy, Suspense, Fragment, useEffect, useMemo, useRef, useState, type ChangeEvent, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { useShallow } from "zustand/react/shallow";
import {
  Axis3d,
  Bone,
  Box,
  Camera,
  Circle,
  Command,
  Cone,
  Cylinder,
  Download,
  Eye,
  EyeOff,
  Grid3x3,
  Hand,
  Image as ImageIcon,
  Keyboard,
  Layers,
  Lightbulb,
  MousePointer2,
  Move,
  Pause,
  Pill,
  Play,
  Redo2,
  RotateCw,
  Scissors,
  Search,
  Square,
  Sun,
  Trash2,
  Undo2,
  Waves,
} from "lucide-react";
import { bakeMaterial, MATERIAL_PRESETS } from "./materials";
import { boxUnwrap } from "./mesh";
import { modifierSummary } from "./modifiers";
import { PRIMITIVE_BLURB } from "./primitives";
import { useLumen, type RightTab } from "./store";
import {
  MODIFIER_LABEL,
  type Brush,
  type Elem,
  type Mode,
  type Modifier,
  type ModifierType,
  type Pivot,
  type PrimitiveSpec,
  type SelectMode,
  type Shading,
  type Vec3,
  type ViewAxis,
  type Workspace,
} from "./types";
import { createViewport } from "./viewport";
import { heavySmooth, heavySubdiv, heavyWeld } from "./workerClient";
import {
  exportGLTF,
  exportOBJ,
  exportPLY,
  exportSTL,
  idbGet,
  idbSet,
  importFile,
  parseProject,
  saveProject,
} from "./io";

const MODES: { id: Mode; label: string }[] = [
  { id: "object", label: "Object" },
  { id: "edit", label: "Edit" },
  { id: "sculpt", label: "Sculpt" },
  { id: "material", label: "Material" },
];

const WORKSPACES: { id: Workspace; label: string }[] = [
  { id: "layout", label: "Layout" },
  { id: "modeling", label: "Modeling" },
  { id: "sculpting", label: "Sculpting" },
  { id: "uv", label: "UV Editing" },
  { id: "shading", label: "Shading" },
  { id: "animation", label: "Animation" },
  { id: "rendering", label: "Rendering" },
];

const TAB_LABEL: Record<RightTab, string> = {
  scene: "Outliner",
  props: "Object",
  material: "Material",
  modify: "Modifiers",
  nodes: "Nodes",
  uv: "UV",
  assets: "Assets",
  learn: "Learn",
};

const TABS: RightTab[] = ["scene", "props", "material", "modify", "nodes", "uv", "assets", "learn"];
const VIEWS: ViewAxis[] = ["front", "back", "left", "right", "top", "bottom"];
const BRUSHES: Brush[] = ["draw", "smooth", "grab", "inflate", "flatten", "crease", "pinch", "clay"];
const ELEMS: Elem[] = ["vert", "edge", "face"];
const SHADINGS: Shading[] = ["wire", "solid", "material", "rendered"];
const PIVOTS: { id: Pivot; label: string }[] = [
  { id: "median", label: "Median" },
  { id: "bbox", label: "Bounding box" },
  { id: "cursor", label: "3D cursor" },
  { id: "individual", label: "Individual" },
];

type ViewportApi = ReturnType<typeof createViewport>;
type BarMenu = "file" | "edit" | "add" | "view" | "select";

function applyWorkspace(id: Workspace) {
  const st = useLumen.getState();
  if (id === "layout") st.patchUi({ workspace: id, mode: "object", rightTab: "scene", timelineOpen: false });
  if (id === "modeling") st.patchUi({ workspace: id, mode: "edit", tool: "select", elem: "face", rightTab: "props" });
  if (id === "sculpting") st.patchUi({ workspace: id, mode: "sculpt", tool: "select", rightTab: "props" });
  if (id === "uv") st.patchUi({ workspace: id, mode: "edit", rightTab: "uv" });
  if (id === "shading") st.patchUi({ workspace: id, mode: "material", rightTab: "nodes", shading: "material" });
  if (id === "animation") st.patchUi({ workspace: id, mode: "object", timelineOpen: true, rightTab: "props" });
  if (id === "rendering") st.patchUi({ workspace: id, mode: "object", shading: "rendered", rightTab: "props" });
}

function hint(s: { mode: Mode; tool: string; elem: Elem; selectMode: SelectMode; brush: Brush }) {
  if (s.tool === "select" && s.selectMode === "box") return "Drag a rectangle. Vertices, faces, or object origins inside it are selected. A tiny drag still clicks. Shift adds.";
  if (s.tool === "select" && s.selectMode === "lasso") return "Drag a freeform loop and release. Anything inside is selected. Shift adds.";
  if (s.mode === "object" && s.tool === "select") return "Click a shape to select it. Drag empty space to orbit, Shift-drag to slide, scroll to zoom. Arrow keys orbit too.";
  if (s.mode === "object" && s.tool === "move") return "Drag the arrows to move the active object. The gizmo is the handle.";
  if (s.mode === "edit" && s.elem === "face" && s.tool === "extrude") return "Click a face, then drag up or down to pull it into a new form.";
  if (s.mode === "edit" && s.tool === "inset") return "Drag on a selected face to push a smaller face inside it.";
  if (s.mode === "edit" && s.tool === "loopcut") return "Click an edge on a four-sided face to slice a loop through the shape.";
  if (s.mode === "edit" && s.tool === "knife") return "Click two points. The cut follows your view.";
  if (s.mode === "edit" && s.tool === "bevel") return "Bevel chamfers every edge of the active object. It is not limited to one edge.";
  if (s.mode === "sculpt") return `Drag on the surface with the ${s.brush} brush. Radius and strength are on the right. X symmetry sculpts both sides.`;
  if (s.mode === "material") return "Pick a preset or edit color, roughness, metal, and glow. Rendered view shows glass and light best.";
  return "Choose a tool on the left. The status bar explains the last action.";
}

const Automate = lazy(() => import("./Automate"));
export function ModelerApp() {
  const s = useLumen(
    useShallow((st) => {
      const { frame: _frame, ...rest } = st;
      return rest;
    }),
  );
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewRef = useRef<ViewportApi | null>(null);
  const statsRef = useRef<HTMLSpanElement>(null);
  const [query, setQuery] = useState("");
  const [recoverDoc, setRecoverDoc] = useState<string | null>(null);
  const [sideW, setSideW] = useState(300);
  const [menuOpen, setMenuOpen] = useState<BarMenu | null>(null);

  useEffect(() => {
    if (!canvasRef.current) return;
    const view = createViewport(canvasRef.current, (next) => {
      const el = statsRef.current;
      if (!el) return;
      el.textContent = `${next.fps} fps · ${next.triangles.toLocaleString()} tris · ${next.calls} draws`;
    });
    viewRef.current = view;
    return () => view.dispose();
  }, []);

  useEffect(() => installDrop(), []);

  useEffect(() => {
    document.title = "Lumen v" + version;
    let stop = false;
    let pending = true;
    const crashed = localStorage.getItem("lumen.session") === "dirty";
    idbGet<string>("autosave")
      .then((saved) => {
        pending = false;
        if (stop || !saved) return;
        if (crashed) {
          const data = JSON.parse(saved);
          setRecoverDoc(data.format ? saved : serializeDoc(data));
          useLumen.getState().patchUi({ modal: "recover" });
        }
      })
      .catch(() => useLumen.getState().setError("Could not read autosave. Download your project to keep a backup."));
    localStorage.setItem("lumen.session", "dirty");
    const leave = () => localStorage.setItem("lumen.session", "clean");
    window.addEventListener("beforeunload", leave);
    const timer = window.setInterval(() => {
      const current = useLumen.getState();
      if (pending || current.modal === "recover") return;
      idbSet("autosave", serializeDoc(current.doc)).catch(() => current.setError("Autosave failed. Download your project."));
    }, 12_000);
    return () => {
      stop = true;
      window.clearInterval(timer);
      window.removeEventListener("beforeunload", leave);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (useLumen.getState().modal === "automate") return;
      if (tag === "INPUT" || tag === "TEXTAREA" || el?.isContentEditable) return;
      const st = useLumen.getState();
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && key === "k") {
        e.preventDefault();
        st.patchUi({ paletteOpen: !st.paletteOpen });
        return;
      }
      if (e.code === "Numpad1") {
        e.preventDefault();
        viewRef.current?.setView(e.ctrlKey ? "back" : "front");
        return;
      }
      if (e.code === "Numpad3") {
        e.preventDefault();
        viewRef.current?.setView(e.ctrlKey ? "left" : "right");
        return;
      }
      if (e.code === "Numpad7") {
        e.preventDefault();
        viewRef.current?.setView(e.ctrlKey ? "bottom" : "top");
        return;
      }
      if (e.code === "Numpad5") {
        e.preventDefault();
        st.patchUi({ ortho: !st.ortho });
        return;
      }
      if (key === "f") viewRef.current?.frameSelection();
      if (key === "delete" || key === "backspace" || (st.blenderKeys && key === "x")) st.deleteSelection();
      if (st.blenderKeys && key === "tab") {
        e.preventDefault();
        st.patchUi({ mode: st.mode === "object" ? "edit" : "object", tool: "select" });
      }
      if (st.blenderKeys && key === "g") st.patchUi({ tool: "move" });
      if (st.blenderKeys && key === "r" && !e.metaKey && !e.ctrlKey) st.patchUi({ tool: "rotate" });
      if (st.blenderKeys && key === "s" && !e.metaKey && !e.ctrlKey) st.patchUi({ tool: "scale" });
      if (st.blenderKeys && key === "e" && st.mode === "edit") st.patchUi({ tool: "extrude", elem: "face" });
      if (st.blenderKeys && key === "i" && st.mode === "edit") st.patchUi({ tool: "inset", elem: "face" });
      if (st.blenderKeys && key === "k" && st.mode === "edit" && !e.metaKey && !e.ctrlKey) st.patchUi({ tool: "knife" });
      if (st.blenderKeys && key === "a" && !e.metaKey && !e.ctrlKey) st.selectAll();
      if (!e.metaKey && !e.ctrlKey && !e.altKey && key === "b") st.patchUi({ tool: "select", selectMode: "box" });
      if (!e.metaKey && !e.ctrlKey && !e.altKey && !e.shiftKey && key === "l") st.patchUi({ tool: "select", selectMode: "lasso" });
      if (e.shiftKey && key === "d") st.duplicate(e.altKey);
      if ((e.metaKey || e.ctrlKey) && key === "j") st.joinSelected();
      if (e.shiftKey && key === "a") st.patchUi({ modal: "add" });
      if (key === "escape") {
        setMenuOpen(null);
        st.patchUi({ paletteOpen: false, menu: null, modal: null });
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const active = s.doc.objects.find((o) => o.id === s.activeId);
  const material = s.doc.materials.find((m) => m.id === active?.materialId) ?? s.doc.materials[0];
  const filtered = useMemo(() => buildCommands(viewRef), [s.revision]).filter((c) =>
    c.label.toLowerCase().includes(query.toLowerCase()),
  );

  const closeMenu = () => setMenuOpen(null);
  const toggleMenu = (id: BarMenu) => setMenuOpen((cur) => (cur === id ? null : id));

  return (
    <div className="lm" style={{ ["--side-w" as string]: `${sideW}px` }}>
      {menuOpen && <div className="lm-dismiss" onClick={closeMenu} />}
      <header className="lm-top">
        <div className="lm-menubar">
          <div className="lm-brand">
            <span className="lm-mark" />
            Lumen
            <small className="lm-version">v{version}</small>
          </div>
          <BarMenuButton id="file" label="File" open={menuOpen} onToggle={toggleMenu}>
            <MenuItem label="New scene" onClick={() => { closeMenu(); if (window.confirm("Start a new scene? The last autosave is still available if this session closes uncleanly.")) s.newScene(); }} />
            <MenuItem label="Save project" onClick={() => { closeMenu(); saveProject(s.doc); }} />
            <MenuItem label="Export…" onClick={() => { closeMenu(); s.patchUi({ modal: "export" }); }} />
            <MenuItem label="Project history…" onClick={() => { closeMenu(); s.patchUi({modal:"library"}); }} />
            <MenuItem label="Inspect scene…" onClick={() => { closeMenu(); s.patchUi({modal:"inspect"}); }} />
            <MenuItem label="Automate…" onClick={() => { closeMenu(); s.patchUi({modal:"automate"}); }} />
            <MenuItem label="Shortcuts" onClick={() => { closeMenu(); s.patchUi({ modal: "shortcuts" }); }} />
          </BarMenuButton>
          <BarMenuButton id="edit" label="Edit" open={menuOpen} onToggle={toggleMenu}>
            <MenuItem label="Undo" onClick={() => { closeMenu(); s.undo(); }} />
            <MenuItem label="Redo" onClick={() => { closeMenu(); s.redo(); }} />
            <MenuItem label="Duplicate" onClick={() => { closeMenu(); s.duplicate(false); }} />
            <MenuItem label="Delete" onClick={() => { closeMenu(); s.deleteSelection(); }} />
            <MenuItem label="Join" onClick={() => { closeMenu(); s.joinSelected(); }} />
            <MenuItem label="Select all" onClick={() => { closeMenu(); s.selectAll(); }} />
          </BarMenuButton>
          <BarMenuButton id="add" label="Add" open={menuOpen} onToggle={toggleMenu}>
            {(["cube", "sphere", "cylinder", "cone", "plane", "torus", "capsule", "rounded"] as PrimitiveSpec["type"][]).map((t) => (
              <MenuItem key={t} label={t[0].toUpperCase() + t.slice(1)} onClick={() => { closeMenu(); s.addPrimitive(t); }} />
            ))}
            <MenuItem label="Sun" onClick={() => { closeMenu(); s.addLight("directional"); }} />
            <MenuItem label="Point light" onClick={() => { closeMenu(); s.addLight("point"); }} />
            <MenuItem label="Spot light" onClick={() => { closeMenu(); s.addLight("spot"); }} />
            <MenuItem label="Area light" onClick={() => { closeMenu(); s.addLight("area"); }} />
            <MenuItem label="Camera" onClick={() => { closeMenu(); s.addCamera(); }} />
            <MenuItem label="Armature" onClick={() => { closeMenu(); s.addArmature(); }} />
          </BarMenuButton>
          <BarMenuButton id="view" label="View" open={menuOpen} onToggle={toggleMenu}>
            {VIEWS.map((axis) => (
              <MenuItem key={axis} label={axis[0].toUpperCase() + axis.slice(1)} onClick={() => { closeMenu(); viewRef.current?.setView(axis); }} />
            ))}
            <MenuItem label={s.ortho ? "Perspective" : "Orthographic"} onClick={() => { closeMenu(); s.patchUi({ ortho: !s.ortho }); }} />
            <MenuItem label="Fullscreen viewport" onClick={() => {closeMenu(); document.querySelector(".lm-stage")?.requestFullscreen?.().catch(()=>s.setError("Fullscreen unavailable."));}} />
            <MenuItem label={s.isolated ? "Exit isolation" : "Isolate selection"} onClick={()=>{closeMenu(); if(s.isolated || s.selectedIds.length) s.patchUi({isolated:s.isolated ? null : [...s.selectedIds]}); else s.setError("Select objects first.");}}/>
            <MenuItem label="Frame selection" onClick={() => { closeMenu(); viewRef.current?.frameSelection(); }} />
            {SHADINGS.map((mode) => (
              <MenuItem key={mode} label={mode[0].toUpperCase() + mode.slice(1)} onClick={() => { closeMenu(); s.patchUi({ shading: mode }); }} />
            ))}
            <MenuItem label="Look through camera" onClick={() => { closeMenu(); viewRef.current?.lookThroughActive(); }} />
          </BarMenuButton>
          <BarMenuButton id="select" label="Select" open={menuOpen} onToggle={toggleMenu}>
            <MenuItem label="Click" onClick={() => { closeMenu(); s.patchUi({ tool: "select", selectMode: "click" }); }} />
            <MenuItem label="Box" onClick={() => { closeMenu(); s.patchUi({ tool: "select", selectMode: "box" }); }} />
            <MenuItem label="Lasso" onClick={() => { closeMenu(); s.patchUi({ tool: "select", selectMode: "lasso" }); }} />
            <MenuItem label="All" onClick={() => { closeMenu(); s.selectAll(); }} />
            <MenuItem label="None" onClick={() => { closeMenu(); s.selectOnly(null); }} />
          </BarMenuButton>
          <div className="lm-spacer" />
          <button type="button" className="lm-search" onClick={() => s.patchUi({ paletteOpen: true })}>
            <Search size={14} />
            Search
            <Command size={12} />
          </button>
          <button type="button" className="lm-chip" title="Beginner or advanced hints" onClick={() => s.patchUi({ beginner: !s.beginner })}>
            {s.beginner ? "Beginner" : "Advanced"}
          </button>
          <button type="button" className="lm-iconbtn" title="Undo" onClick={s.undo}><Undo2 size={14} /></button>
          <button type="button" className="lm-iconbtn" title="Redo" onClick={s.redo}><Redo2 size={14} /></button>
          <button type="button" className="lm-iconbtn" title="Side panel" onClick={() => s.patchUi({ sideOpen: !s.sideOpen })}><Layers size={14} /></button>
        </div>
        <div className="lm-workspaces">
          {WORKSPACES.map((w) => (
            <button key={w.id} type="button" className={s.workspace === w.id ? "on" : ""} onClick={() => applyWorkspace(w.id)}>
              {w.label}
            </button>
          ))}
        </div>
      </header>
      <div className="lm-body">
        <aside className="lm-rail">
          <Tool icon={<MousePointer2 size={16} />} label="Select" on={s.tool === "select"} onClick={() => s.patchUi({ tool: "select" })} show={s.beginner} />
          <Tool icon={<Move size={16} />} label="Move" on={s.tool === "move"} onClick={() => s.patchUi({ tool: "move" })} show={s.beginner} />
          <Tool icon={<RotateCw size={16} />} label="Rotate" on={s.tool === "rotate"} onClick={() => s.patchUi({ tool: "rotate" })} show={s.beginner} />
          <Tool icon={<Axis3d size={16} />} label="Scale" on={s.tool === "scale"} onClick={() => s.patchUi({ tool: "scale" })} show={s.beginner} />
          {s.mode === "edit" && (
            <Fragment>
              <Tool icon={<Box size={16} />} label="Extrude" on={s.tool === "extrude"} onClick={() => s.patchUi({ tool: "extrude", elem: "face" })} show={s.beginner} />
              <Tool icon={<Square size={16} />} label="Inset" on={s.tool === "inset"} onClick={() => s.patchUi({ tool: "inset", elem: "face" })} show={s.beginner} />
              <Tool icon={<Diamond />} label="Bevel" on={s.tool === "bevel"} onClick={() => s.patchUi({ tool: "bevel" })} show={s.beginner} />
              <Tool icon={<Grid3x3 size={16} />} label="Loop" on={s.tool === "loopcut"} onClick={() => s.patchUi({ tool: "loopcut" })} show={s.beginner} />
              <Tool icon={<Scissors size={16} />} label="Knife" on={s.tool === "knife"} onClick={() => s.patchUi({ tool: "knife" })} show={s.beginner} />
            </Fragment>
          )}
          {s.mode === "sculpt" && BRUSHES.map((b) => (
            <Tool key={b} icon={<Hand size={16} />} label={b} on={s.brush === b} onClick={() => s.patchUi({ brush: b })} show={s.beginner} />
          ))}
        </aside>
        <div className="lm-stage">
          <div className="lm-viewbar">
            {MODES.map((m) => (
              <button key={m.id} type="button" className={s.mode === m.id ? "on" : ""} onClick={() => s.patchUi({ mode: m.id, tool: m.id === "sculpt" ? "select" : s.tool })}>
                {m.label}
              </button>
            ))}
            {s.mode === "edit" && ELEMS.map((el) => (
              <button key={el} type="button" className={s.elem === el ? "on" : ""} onClick={() => s.patchUi({ elem: el })}>
                {el[0].toUpperCase() + el.slice(1)}
              </button>
            ))}
            <span className="lm-sep" />
            {(["click", "box", "lasso"] as SelectMode[]).map((mode) => (
              <button key={mode} type="button" title={`${mode} select`} className={s.tool === "select" && s.selectMode === mode ? "on" : ""} onClick={() => s.patchUi({ tool: "select", selectMode: mode })}>
                {mode[0].toUpperCase() + mode.slice(1)}
              </button>
            ))}
            <span className="lm-sep" />
            <select title="Pivot" value={s.pivot} onChange={(e) => s.patchUi({ pivot: e.target.value as Pivot })}>
              {PIVOTS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
            <button type="button" className={s.snapGrid ? "on" : ""} title="Snap to grid" onClick={() => s.patchUi({ snapGrid: !s.snapGrid })}>Grid</button>
            <button type="button" className={s.snapVert ? "on" : ""} title="Snap to vertex" onClick={() => s.patchUi({ snapVert: !s.snapVert })}>Vertex snap</button>
            <button type="button" className={s.ortho ? "on" : ""} title="Orthographic camera" onClick={() => s.patchUi({ ortho: !s.ortho })}>Ortho</button>
            <select title="Shading" value={s.shading} onChange={(e) => s.patchUi({ shading: e.target.value as Shading })}>
              {SHADINGS.map((mode) => <option key={mode} value={mode}>{mode[0].toUpperCase() + mode.slice(1)}</option>)}
            </select>
            <button type="button" className={s.timelineOpen ? "on" : ""} onClick={() => s.patchUi({ timelineOpen: !s.timelineOpen })}>Timeline</button>
            <button type="button" onClick={() => viewRef.current?.frameSelection()}>Frame</button>
          </div>
          <div className="lm-view">
            <canvas ref={canvasRef} className="lm-canvas" />
            <div className="lm-hint">
              <b>{s.mode} · {s.mode === "sculpt" ? s.brush : s.tool}.</b> {hint(s)}
            </div>
            <div className="lm-nav" aria-label="Views">
              <button type="button" title="Back" onClick={() => viewRef.current?.setView("back")}>Bk</button>
              <button type="button" title="Top" onClick={() => viewRef.current?.setView("top")}>Top</button>
              <button type="button" title="Bottom" onClick={() => viewRef.current?.setView("bottom")}>Bot</button>
              <button type="button" title="Left" onClick={() => viewRef.current?.setView("left")}>L</button>
              <button type="button" title={s.ortho ? "Orthographic" : "Perspective"} className={s.ortho ? "on" : ""} onClick={() => s.patchUi({ ortho: !s.ortho })}>{s.ortho ? "Ort" : "Per"}</button>
              <button type="button" title="Right" onClick={() => viewRef.current?.setView("right")}>R</button>
              <span />
              <button type="button" title="Front" onClick={() => viewRef.current?.setView("front")}>Front</button>
              <span />
            </div>
          </div>
          {s.timelineOpen && <Timeline onPlay={() => s.patchUi({ playing: !s.playing })} />}
        </div>
        <div className="lm-resizer" onPointerDown={(e) => dragWidth(e, sideW, setSideW)} />
        <aside className={`lm-side ${s.sideOpen ? "open" : ""}`}>
          <div className="lm-side-tabs">
            {TABS.map((tab) => (
              <button key={tab} type="button" className={s.rightTab === tab ? "on" : ""} onClick={() => s.patchUi({ rightTab: tab })}>
                {TAB_LABEL[tab]}
              </button>
            ))}
          </div>
          <div className="lm-side-body">
            {s.rightTab === "scene" && <Outliner />}
            {s.rightTab === "props" && <Properties view={viewRef} />}
            {s.rightTab === "material" && material && <MaterialPanel materialId={material.id} />}
            {s.rightTab === "modify" && <ModifierPanel />}
            {s.rightTab === "assets" && <AssetPanel />}
            {s.rightTab === "learn" && <LearnPanel />}
            {s.rightTab === "nodes" && material && <NodePanel materialId={material.id} />}
            {s.rightTab === "uv" && <UvPanel />}
          </div>
        </aside>
      </div>
      <footer className="lm-status">
        <span>{s.status}</span>
        <span>{useMemo(()=>s.doc.objects.reduce((n,o)=>n+(o.visible && o.geometryId && (!s.isolated || s.isolated.includes(o.id)) ? (s.doc.geometries[o.geometryId]?.mesh.pos.length ?? 0)/3 : 0),0),[s.doc,s.revision,s.isolated]).toLocaleString()} base verts</span>
        <span ref={statsRef}>—</span>
      </footer>
      {s.toast && <div className="lm-toast" onClick={s.dismissToast}>{s.toast}</div>}
      {s.menu && (
        <div className="lm-menu" style={{ left: s.menu.x, top: s.menu.y }} onMouseLeave={() => s.patchUi({ menu: null })}>
          <MenuItem label="Frame selection" onClick={() => { viewRef.current?.frameSelection(); s.patchUi({ menu: null }); }} />
          {SHADINGS.map((mode) => (
            <MenuItem key={mode} label={mode[0].toUpperCase() + mode.slice(1)} onClick={() => s.patchUi({ shading: mode, menu: null })} />
          ))}
          <MenuItem label="Box select" onClick={() => s.patchUi({ tool: "select", selectMode: "box", menu: null })} />
          <MenuItem label="Lasso select" onClick={() => s.patchUi({ tool: "select", selectMode: "lasso", menu: null })} />
          <MenuItem label="Duplicate" onClick={() => { s.duplicate(false); s.patchUi({ menu: null }); }} />
          <MenuItem label="Delete" onClick={() => { s.deleteSelection(); s.patchUi({ menu: null }); }} />
        </div>
      )}
      {s.paletteOpen && (
        <div className="lm-overlay" onClick={() => s.patchUi({ paletteOpen: false })}>
          <div className="lm-palette" onClick={(e) => e.stopPropagation()}>
            <input autoFocus placeholder="Search tools, shapes, modifiers…" value={query} onChange={(e) => setQuery(e.target.value)} />
            <div style={{ maxHeight: 360, overflow: "auto" }}>
              {filtered.map((c) => (
                <button key={c.id} type="button" className="lm-row" onClick={() => { c.run(); s.patchUi({ paletteOpen: false }); setQuery(""); }}>
                  {c.label}
                </button>
              ))}
              {filtered.length === 0 && <div className="lm-muted" style={{ padding: 12 }}>No matching command.</div>}
            </div>
          </div>
        </div>
      )}
      {s.showOnboarding && (
        <div className="lm-overlay">
          <div className="lm-dialog">
            <h2>Make a 3D shape without the Blender maze</h2>
            <p className="lm-muted">Lumen v{version} is a browser modeler. You can select, extrude, sculpt, shade, animate, and export. It is not a full Blender clone — limitations are listed under Learn.</p>
            <ol>
              <li>Drag empty space to orbit. Scroll to zoom. The corner gizmo jumps to front, side, and top.</li>
              <li>Click the cube, switch to Edit, choose Extrude, and drag a face.</li>
              <li>Open Material and pick a one-click preset.</li>
              <li>Open Timeline, add a keyframe, then press play.</li>
            </ol>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="lm-chip on" onClick={() => { localStorage.setItem("lumen.onboarded", "1"); s.patchUi({ showOnboarding: false }); }}>Start modeling</button>
              <button type="button" className="lm-chip" onClick={() => { localStorage.setItem("lumen.onboarded", "1"); s.patchUi({ showOnboarding: false, rightTab: "learn" }); }}>Show the guide</button>
            </div>
          </div>
        </div>
      )}
      {s.modal === "library" && <div className="lm-overlay"><History capture={()=>viewRef.current?.snapshotCanvas()} close={()=>s.patchUi({modal:null})}/></div>}
      {s.modal === "inspect" && <div className="lm-overlay"><Inspector close={()=>s.patchUi({modal:null})}/></div>}
      {s.modal === "automate" && <Suspense fallback={<div className="lm-overlay">Loading editor…</div>}><Automate close={()=>s.patchUi({modal:null})}/></Suspense>}
      {s.modal === "add" && <AddDialog onClose={() => s.patchUi({ modal: null })} />}
      {s.modal === "export" && <ExportDialog view={viewRef} onClose={() => s.patchUi({ modal: null })} />}
      {s.modal === "shortcuts" && <ShortcutDialog onClose={() => s.patchUi({ modal: null })} />}
      {s.modal === "recover" && recoverDoc && (
        <div className="lm-overlay">
          <div className="lm-dialog">
            <h2>Restore autosave?</h2>
            <p className="lm-muted">The last session did not close cleanly. You can restore the autosaved scene or start fresh.</p>
            <div style={{ display: "flex", gap: 8 }}>
              <button type="button" className="lm-chip on" onClick={() => {
                try {
                  s.loadDoc(parseProject(recoverDoc), "Restored autosave.");
                } catch (err) {
                  s.setError(err instanceof Error ? err.message : "Restore failed");
                }
                s.patchUi({ modal: null });
              }}>Restore</button>
              <button type="button" className="lm-chip" onClick={() => s.patchUi({ modal: null })}>Dismiss</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function BarMenuButton({ id, label, open, onToggle, children }: { id: BarMenu; label: string; open: BarMenu | null; onToggle: (id: BarMenu) => void; children: ReactNode }) {
  const on = open === id;
  return (
    <div className="lm-menuwrap">
      <button type="button" className={on ? "on" : ""} aria-expanded={on} onClick={() => onToggle(id)}>{label}</button>
      {on && <div className="lm-drop" role="menu">{children}</div>}
    </div>
  );
}

function MenuItem({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="lm-row" role="menuitem" onClick={onClick}>{label}</button>;
}

function Tool({ icon, label, on, onClick, show }: { icon: ReactNode; label: string; on: boolean; onClick: () => void; show: boolean }) {
  return (
    <button type="button" className={`lm-tool ${on ? "on" : ""}`} title={label} onClick={onClick}>
      {icon}
      {show && <span>{label}</span>}
    </button>
  );
}

function Diamond() {
  return (
    <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
      <path d="M8 1.5 14 8 8 14.5 2 8Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
    </svg>
  );
}

function dragWidth(e: ReactPointerEvent, start: number, set: (n: number) => void) {
  const x0 = e.clientX;
  const move = (ev: PointerEvent) => set(Math.max(240, Math.min(520, start + (x0 - ev.clientX))));
  const up = () => {
    window.removeEventListener("pointermove", move);
    window.removeEventListener("pointerup", up);
  };
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up);
}

function Fold({ title, children }: { title: string; children: ReactNode }) {
  return (
    <details className="lm-fold" open>
      <summary>{title}</summary>
      {children}
    </details>
  );
}

function Outliner() {
  const s = useLumen();
  return (
    <>
    <Fold title="Viewport">
          <label className="lm-row">Grid spacing <select className="lm-field" value={s.gridSize} onChange={e=>s.patchUi({gridSize:Number(e.target.value)})}>{[0.01,0.05,0.1,0.25,0.5,1,2,5,10].map(n=><option key={n}>{n}</option>)}</select></label>
          <label className="lm-row"><input type="checkbox" checked={s.showGrid} onChange={()=>s.patchUi({showGrid:!s.showGrid})}/> Show grid</label>
          <label className="lm-row">Exposure <input type="range" min="0.1" max="4" step="0.05" value={s.exposure} onChange={e=>s.patchUi({exposure:Number(e.target.value)})}/>{s.exposure.toFixed(2)}</label>
    </Fold>
    <Fold title="Outliner">
      <div className="lm-muted" onDragOver={e=>e.preventDefault()} onDrop={e=>{const id=e.dataTransfer.getData("application/lumen-id");if(id)s.setParent(id,null);}}>Drop here to unparent · transforms stay local</div>
      {s.doc.objects.map((o) => (
        <div key={o.id} draggable onDragStart={e=>e.dataTransfer.setData("application/lumen-id",o.id)}
          onDragOver={e=>e.preventDefault()} onDrop={e=>{const id=e.dataTransfer.getData("application/lumen-id");if(id)s.setParent(id,o.id);}}
          className={`lm-row ${s.activeId === o.id ? "on" : ""}`}>
          <button type="button" style={{ flex: 1, textAlign: "left" }} onClick={() => s.selectOnly(o.id)}>
            {o.name} <span className="lm-muted">{o.kind}{o.parentId && " · child of "+s.doc.objects.find(p=>p.id===o.parentId)?.name}</span>
          </button>
          <button type="button" title="Visibility" onClick={() => s.setVisible(o.id, !o.visible)}>
            {o.visible ? <Eye size={14} /> : <EyeOff size={14} />}
          </button>
        </div>
      ))}
    </Fold></>
  );
}

function Properties({ view }: { view: RefObject<ViewportApi | null> }) {
  const s = useLumen();
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  if (!obj) return <p className="lm-muted">Nothing selected.</p>;
  const setNum = (axis: 0 | 1 | 2, value: string, channel: "position" | "rotation" | "scale") => {
    const next = [...obj[channel]] as Vec3;
    next[axis] = Number(value);
    if (Number.isFinite(next[axis])) s.setTransform(obj.id, { [channel]: next });
  };
  return (
    <Fragment>
      <Fold title={obj.name}>
        <input className="lm-field" value={obj.name} onChange={(e) => s.rename(obj.id, e.target.value)} />
        <p className="lm-muted">{obj.kind === "mesh" ? "Move, rotate, and scale use the gizmo in the view." : "This object affects the scene but is not a mesh."}</p>
        {(["position", "rotation", "scale"] as const).map((channel) => (
          <div key={channel}>
            <div className="lm-label">{channel}</div>
            <div className="lm-grid3">
              {([0, 1, 2] as const).map((axis) => (
                <input key={axis} className="lm-field" type="number" step="0.1" value={obj[channel][axis]} onChange={(e) => setNum(axis, e.target.value, channel)} />
              ))}
            </div>
          </div>
        ))}
      </Fold>
      {obj.kind === "mesh" && obj.primitive && (
        <Fold title="Shape settings">
          <p className="lm-muted">{PRIMITIVE_BLURB[obj.primitive.type]} Editing with tools will clear these controls.</p>
          <label className="lm-label">Segments</label>
          <input className="lm-field" type="number" min={3} max={64} value={obj.primitive.segments} onChange={(e) => {
            if (!obj.primitive) return;
            s.updatePrimitive(obj.id, { ...obj.primitive, segments: Number(e.target.value) });
          }} />
        </Fold>
      )}
      {obj.kind === "light" && (
        <Fold title="Light">
          <p className="lm-muted">Area lights light the surface but do not cast shadows in the browser. Use a spot or sun for shadows.</p>
          <LightFields />
        </Fold>
      )}
      {obj.kind === "camera" && (
        <Fold title="Camera">
          <button type="button" className="lm-chip" onClick={() => view.current?.lookThroughActive()}>Look through camera</button>
          <label className="lm-label">Focus distance (depth of field in Rendered view)</label>
          <input className="lm-field" type="number" step="0.1" value={obj.focus ?? 8} onChange={(e) => patchCamera(obj.id, { focus: Number(e.target.value) })} />
          <label className="lm-label">Aperture (0 disables blur)</label>
          <input className="lm-field" type="number" step="0.005" value={obj.aperture ?? 0} onChange={(e) => patchCamera(obj.id, { aperture: Number(e.target.value) })} />
        </Fold>
      )}
      {obj.jointBinding && <Fold title="Imported skin">
        <p className="lm-muted">{obj.jointBinding.joints.length} joints · Select a joint to edit its local transform. Edit mode shows the rest mesh.</p>
        <select className="lm-field" value="" onChange={e=>s.selectOnly(e.target.value)}>
          <option disabled value="">Select joint…</option>
          {obj.jointBinding.joints.map(id=><option key={id} value={id}>{s.doc.objects.find(o=>o.id===id)?.name}</option>)}
        </select>
        <button className="lm-chip" onClick={()=>s.detachSkin(obj.id)}>Detach skin</button>
      </Fold>}
      {obj.kind === "mesh" && !obj.jointBinding && s.doc.objects.some(o=>o.kind==="armature") && (
        <Fold title="Skinning">
          <p className="lm-muted">Auto-weight in local space. Align the mesh and rig origins before binding.</p>
          {s.doc.objects.filter(o=>o.kind==="armature").map(o=><button key={o.id} className="lm-chip" onClick={()=>s.bindArmature(o.id)}>{obj.armatureId===o.id?"Rebind":"Bind"} to {o.name}</button>)}
          {obj.skin && <button className="lm-chip" onClick={()=>s.detachSkin(obj.id)}>Detach skin</button>}
        </Fold>
      )}
      {obj.kind === "armature" && (
        <Fold title="Bones">
          <p className="lm-muted">Bind from mesh properties. Rotate bones here and use Keyframe to record the pose.</p>
          {obj.bones?.map((b) => (
            <div key={b.id}>
              <div className="lm-label">{b.name}</div>
              <div className="lm-grid3">
                {b.rotation.map((v, i) => (
                  <input key={i} className="lm-field" type="number" step="0.05" value={v} onChange={(e) => {
                    const rotation = [...b.rotation] as Vec3;
                    rotation[i] = Number(e.target.value);
                    s.setBoneRotation(b.id, rotation);
                  }} />
                ))}
              </div>
            </div>
          ))}

        </Fold>
      )}
      {s.mode === "edit" && (
        <Fold title="Edit selection">
          {s.elem==="vert" && (obj.jointBinding || obj.skin) && <WeightEditor key={obj.id} obj={obj}/>}
          <div style={{ display: "flex", gap: 6 }}>
            {ELEMS.map((el) => (
              <button key={el} type="button" className={`lm-chip ${s.elem === el ? "on" : ""}`} onClick={() => s.patchUi({ elem: el })}>{el}</button>
            ))}
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            <button type="button" className="lm-mini" onClick={() => s.applyExtrude(0.4)}>Extrude 0.4</button>
            <button type="button" className="lm-mini" onClick={() => s.applyInset(0.15)}>Inset</button>
            <button type="button" className="lm-mini" onClick={() => s.applyBevel(0.1)}>Bevel all</button>
            <button type="button" className="lm-mini" onClick={s.applyMerge}>Merge verts</button>
            <button type="button" className="lm-mini" onClick={() => s.applyWeld(0.001)}>Weld</button>
            <button type="button" className="lm-mini" onClick={() => s.applySmooth(0.5)}>Smooth</button>
            <button type="button" className="lm-mini" onClick={s.applySubdiv}>Subdivide</button>
            <button type="button" className="lm-mini" onClick={s.applyRecalc}>Recalc normals</button>
            <button type="button" className="lm-mini" onClick={s.applyFlip}>Flip</button>
            <button type="button" className="lm-mini" onClick={s.applyQuads}>Make quads</button>
            <button type="button" className="lm-mini" onClick={s.applyRip}>Rip faces</button>
            <button type="button" className="lm-mini" onClick={s.separateSelected}>Separate</button>
          </div>
          <label className="lm-row"><input type="checkbox" checked={s.proportional} onChange={(e) => s.patchUi({ proportional: e.target.checked })} /> Proportional edit</label>
          <label className="lm-row"><input type="checkbox" checked={s.symmetryX} onChange={(e) => s.patchUi({ symmetryX: e.target.checked })} /> X symmetry</label>
          <label className="lm-row">Loop cut {Math.round(s.cutRatio*100)}% <input type="range" min="0.05" max="0.95" step="0.05" value={s.cutRatio} onChange={e=>s.patchUi({cutRatio:Number(e.target.value)})}/></label>
          <label className="lm-row"><input type="checkbox" checked={s.snapGrid} onChange={(e) => s.patchUi({ snapGrid: e.target.checked })} /> Grid snap</label>
          <label className="lm-row"><input type="checkbox" checked={s.snapVert} onChange={(e) => s.patchUi({ snapVert: e.target.checked })} /> Vertex snap</label>
        </Fold>
      )}
      {s.mode === "sculpt" && (
        <Fold title="Brush">
          <label className="lm-label">Radius {s.brushRadius.toFixed(2)}</label>
          <input className="lm-field" type="range" min={0.05} max={2} step={0.01} value={s.brushRadius} onChange={(e) => s.patchUi({ brushRadius: Number(e.target.value) })} />
          <label className="lm-label">Strength {s.brushStrength.toFixed(2)}</label>
          <input className="lm-field" type="range" min={0.02} max={1} step={0.01} value={s.brushStrength} onChange={(e) => s.patchUi({ brushStrength: Number(e.target.value) })} />
          <label className="lm-row"><input type="checkbox" checked={s.symmetryX} onChange={(e) => s.patchUi({ symmetryX: e.target.checked })} /> Symmetrical sculpting on X</label>
        </Fold>
      )}
    </Fragment>
  );
}

function patchCamera(id: string, patch: { focus?: number; aperture?: number }) {
  const obj = useLumen.getState().doc.objects.find((o) => o.id === id);
  if (!obj) return;
  Object.assign(obj, patch);
  useLumen.setState({ revision: useLumen.getState().revision + 1 });
}

function LightFields() {
  const s = useLumen();
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  if (!obj) return null;
  return (
    <Fragment>
      <label className="lm-label">Intensity</label>
      <input className="lm-field" type="number" step="0.1" value={obj.lightIntensity ?? 1} onChange={(e) => {
        obj.lightIntensity = Number(e.target.value);
        useLumen.setState({ revision: s.revision + 1 });
      }} />
      <input className="lm-field" type="color" value={obj.lightColor || "#ffffff"} onChange={(e) => {
        obj.lightColor = e.target.value;
        useLumen.setState({ revision: s.revision + 1 });
      }} />
    </Fragment>
  );
}

function MaterialPanel({ materialId }: { materialId: string }) {
  const s = useLumen();
  const mat = s.doc.materials.find((m) => m.id === materialId);
  if (!mat) return null;
  const set = (patch: Parameters<typeof s.updateMaterial>[1]) => s.updateMaterial(mat.id, patch);
  return (
    <Fragment>
      <Fold title="One-click looks">
        <div className="lm-presets">
          {MATERIAL_PRESETS.map((p) => (
            <button key={p.name} type="button" className="lm-row" onClick={() => s.applyPreset(p.name)}>
              <span className="lm-swatch" style={{ background: p.patch.color }} />
              <span>{p.name}<div className="lm-muted">{p.blurb}</div></span>
            </button>
          ))}
        </div>
      </Fold>
      <Fold title={mat.name}>
        <MaterialBall color={mat.color} />
        <label className="lm-label">Base color</label>
        <input className="lm-field" type="color" value={mat.color} onChange={(e) => set({ color: e.target.value })} />
        <label className="lm-label">Roughness {mat.roughness.toFixed(2)}</label>
        <input className="lm-field" type="range" min={0} max={1} step={0.01} value={mat.roughness} onChange={(e) => set({ roughness: Number(e.target.value) })} />
        <label className="lm-label">Metallic {mat.metalness.toFixed(2)}</label>
        <input className="lm-field" type="range" min={0} max={1} step={0.01} value={mat.metalness} onChange={(e) => set({ metalness: Number(e.target.value) })} />
        <label className="lm-label">Opacity {mat.opacity.toFixed(2)}</label>
        <input className="lm-field" type="range" min={0.05} max={1} step={0.01} value={mat.opacity} onChange={(e) => set({ opacity: Number(e.target.value) })} />
        <label className="lm-label">Transmission {mat.transmission.toFixed(2)}</label>
        <input className="lm-field" type="range" min={0} max={1} step={0.01} value={mat.transmission} onChange={(e) => set({ transmission: Number(e.target.value) })} />
        <label className="lm-label">Emission</label>
        <input className="lm-field" type="color" value={mat.emission} onChange={(e) => set({ emission: e.target.value })} />
        <input className="lm-field" type="number" step="0.1" value={mat.emissionIntensity} onChange={(e) => set({ emissionIntensity: Number(e.target.value) })} />
        <label className="lm-mini">
          <ImageIcon size={14} /> Color texture
          <input hidden type="file" accept="image/*" onChange={(e) => readImage(e, (url) => set({ mapUrl: url }))} />
        </label>
        <label className="lm-mini">
          <ImageIcon size={14} /> Normal map
          <input hidden type="file" accept="image/*" onChange={(e) => readImage(e, (url) => set({ normalUrl: url }))} />
        </label>
        <button type="button" className="lm-chip" onClick={() => s.patchUi({ rightTab: "nodes" })}>Open node editor</button>
      </Fold>
    </Fragment>
  );
}

function readImage(e: ChangeEvent<HTMLInputElement>, done: (url: string) => void) {
  const file = e.target.files?.[0];
  if (!file) return;
  if (file.size > 2_500_000) {
    useLumen.getState().setError("That image is over 2.5 MB. Use a smaller texture so the project can still autosave.");
    return;
  }
  const reader = new FileReader();
  reader.onload = () => done(String(reader.result));
  reader.readAsDataURL(file);
}

function MaterialBall({ color }: { color: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (!ref.current) return;
    let dead = false;
    let renderer: { dispose: () => void } | null = null;
    (async () => {
      const THREE = await import("three");
      if (dead || !ref.current) return;
      const gl = new THREE.WebGLRenderer({ canvas: ref.current, antialias: true, alpha: true });
      renderer = gl;
      gl.setSize(120, 90, false);
      const scene = new THREE.Scene();
      const camera = new THREE.PerspectiveCamera(35, 120 / 90, 0.1, 10);
      camera.position.z = 3.2;
      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      const key = new THREE.DirectionalLight(0xffffff, 2);
      key.position.set(2, 3, 2);
      scene.add(key);
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.8, 32, 24),
        new THREE.MeshPhysicalMaterial({ color, roughness: 0.35, metalness: 0.1 }),
      );
      scene.add(mesh);
      gl.render(scene, camera);
      mesh.geometry.dispose();
      mesh.material.dispose();
    })();
    return () => {
      dead = true;
      renderer?.dispose();
    };
  }, [color]);
  return <canvas ref={ref} width={120} height={90} style={{ width: 120, height: 90 }} />;
}

function ModifierPanel() {
  const s = useLumen();
  const obj = s.doc.objects.find((o) => o.id === s.activeId && o.kind === "mesh");
  if (!obj) return <p className="lm-muted">Select a mesh to stack modifiers. They stay editable until you apply them.</p>;
  const types = Object.keys(MODIFIER_LABEL) as ModifierType[];
  return (
    <Fold title="Modifier stack">
      <p className="lm-muted">Order matters. Mirror, then subdivide, is different from the reverse. Disable a row to preview without it.</p>
      <select className="lm-select" defaultValue="" onChange={(e) => {
        if (e.target.value) s.addModifier(e.target.value as ModifierType);
        e.target.value = "";
      }}>
        <option value="">Add a modifier…</option>
        {types.map((t) => <option key={t} value={t}>{MODIFIER_LABEL[t]}</option>)}
      </select>
      {obj.modifiers.map((m) => (
        <div key={m.id} className="lm-card">
          <div className="lm-row">
            <strong style={{ flex: 1 }}>{m.name}</strong>
            <button type="button" onClick={() => s.updateModifier(m.id, { enabled: !m.enabled })}>{m.enabled ? "On" : "Off"}</button>
            <button type="button" onClick={() => s.moveModifier(m.id, -1)}>Up</button>
            <button type="button" onClick={() => s.moveModifier(m.id, 1)}>Down</button>
            <button type="button" onClick={() => s.applyModifierOp(m.id)}>Apply</button>
            <button type="button" className="lm-danger" onClick={() => s.removeModifier(m.id)}><Trash2 size={14} /></button>
          </div>
          <p className="lm-muted">{modifierSummary(m, s.doc.objects)}</p>
          {m.type === "subsurf" && (
            <input className="lm-field" type="number" min={0} max={3} value={m.levels ?? 1} onChange={(e) => s.updateModifier(m.id, { levels: Number(e.target.value) })} />
          )}
          {m.type === "mirror" && (
            <select className="lm-select" value={m.axis} onChange={(e) => s.updateModifier(m.id, { axis: e.target.value as Modifier["axis"] })}>
              <option value="x">X</option>
              <option value="y">Y</option>
              <option value="z">Z</option>
            </select>
          )}
          {m.type === "array" && (
            <div className="lm-grid3">
              <input className="lm-field" type="number" value={m.count ?? 3} onChange={(e) => s.updateModifier(m.id, { count: Number(e.target.value) })} />
              {(m.offset ?? [2, 0, 0]).map((v, i) => (
                <input key={i} className="lm-field" type="number" step="0.1" value={v} onChange={(e) => {
                  const offset = [...(m.offset ?? [2, 0, 0])] as Vec3;
                  offset[i] = Number(e.target.value);
                  s.updateModifier(m.id, { offset });
                }} />
              ))}
            </div>
          )}
          {m.type === "boolean" && (
            <Fragment>
              <select className="lm-select" value={m.operation} onChange={(e) => s.updateModifier(m.id, { operation: e.target.value as Modifier["operation"] })}>
                <option value="difference">Difference</option>
                <option value="union">Union</option>
                <option value="intersection">Intersection</option>
              </select>
              <select className="lm-select" value={m.targetId ?? ""} onChange={(e) => s.updateModifier(m.id, { targetId: e.target.value })}>
                <option value="">Pick the other object…</option>
                {s.doc.objects.filter((o) => o.kind === "mesh" && o.id !== obj.id).map((o) => (
                  <option key={o.id} value={o.id}>{o.name}</option>
                ))}
              </select>
            </Fragment>
          )}
          {(m.type === "bevel" || m.type === "solidify" || m.type === "displace" || m.type === "decimate" || m.type === "smooth") && (
            <input className="lm-field" type="number" step="0.01" value={m.amount ?? m.thickness ?? m.strength ?? m.ratio ?? 0.2} onChange={(e) => {
              const n = Number(e.target.value);
              if (m.type === "bevel") s.updateModifier(m.id, { amount: n });
              if (m.type === "solidify") s.updateModifier(m.id, { thickness: n });
              if (m.type === "displace" || m.type === "smooth") s.updateModifier(m.id, { strength: n });
              if (m.type === "decimate") s.updateModifier(m.id, { ratio: n });
            }} />
          )}
          {m.type === "deform" && (
            <select className="lm-select" value={m.deform} onChange={(e) => s.updateModifier(m.id, { deform: e.target.value as Modifier["deform"] })}>
              <option value="bend">Bend</option>
              <option value="twist">Twist</option>
              <option value="taper">Taper</option>
            </select>
          )}
        </div>
      ))}
      <button type="button" className="lm-mini" onClick={async () => {
        const meshObj = useLumen.getState().doc.objects.find((o) => o.id === useLumen.getState().activeId);
        const geo = meshObj?.geometryId ? useLumen.getState().doc.geometries[meshObj.geometryId] : null;
        if (!geo) return;
        useLumen.getState().beginChange();
        const mesh = await heavySubdiv(geo.mesh, 1);
        useLumen.getState().writeMesh(mesh);
        useLumen.getState().setStatus("Subdivision ran in the background when the mesh was large.");
      }}>Heavy subdivide (worker)</button>
    </Fold>
  );
}

function AssetPanel() {
  const s = useLumen();
  return (
    <Fold title="Assets">
      <p className="lm-muted">Primitives and materials live in this project. Drop a glTF, OBJ, STL, PLY, or FBX file on the window.</p>
      <div className="lm-presets">
        {(Object.keys(PRIMITIVE_BLURB) as PrimitiveSpec["type"][]).map((t) => (
          <button key={t} type="button" className="lm-row" onClick={() => s.addPrimitive(t)}>{t}</button>
        ))}
      </div>
      <h3>Materials</h3>
      {s.doc.materials.map((m) => (
        <button key={m.id} type="button" className="lm-row" onClick={() => s.assignMaterial(m.id)}>
          <span className="lm-swatch" style={{ background: m.color }} />
          {m.name}
        </button>
      ))}
      <button type="button" className="lm-chip" onClick={s.newMaterial}>New material</button>
    </Fold>
  );
}

function LearnPanel() {
  const s = useLumen();
  return (
    <Fold title="How to start">
      <p>1. Orbit with an empty-space drag or the middle mouse button.</p>
      <p>2. Add a shape. A cube is the easiest thing to extrude.</p>
      <p>3. Switch to Edit, choose faces, and drag Extrude.</p>
      <p>4. Give it a material preset. Switch the view to Rendered to see light and glass.</p>
      <p>5. Select the object, press the keyframe button, move it, keyframe again, then play.</p>
      <p>Box and lasso are on the view header. The corner gizmo and numpad 1 / 3 / 7 set front, side, and top. Ortho is the Ortho button or numpad 5. Vertex snap is the Vert button.</p>
      <h3>Limits, stated plainly</h3>
      <p className="lm-muted">This is not Blender. There is no .blend import. FBX is geometry-only and may drop skins. Booleans need closed, overlapping solids. Sculpting pushes existing vertices — subdivide first for more detail. The node editor is a small color / noise / mix graph, not Cycles. Area lights do not cast shadows. Save a .lumen project to keep native rig controls. GLB and glTF export skeletons as joint trees. Ambient occlusion is vertex-based, not screen-space, and shows in Rendered view as darker creases. Bevel is the whole object, not one edge.</p>
      <button type="button" className="lm-chip" onClick={() => s.patchUi({ modal: "shortcuts" })}><Keyboard size={14} /> Shortcuts</button>
      <label className="lm-row"><input type="checkbox" checked={s.blenderKeys} onChange={(e) => s.patchUi({ blenderKeys: e.target.checked })} /> Blender-like keys (G R S E Tab)</label>
      <label className="lm-row"><input type="checkbox" checked={s.showTopology} onChange={(e) => s.patchUi({ showTopology: e.target.checked })} /> Show ngon edges</label>
    </Fold>
  );
}

function NodePanel({ materialId }: { materialId: string }) {
  const s = useLumen();
  const mat = s.doc.materials.find((m) => m.id === materialId);
  if (!mat) return null;
  const baked = bakeMaterial({ ...mat, useNodes: true });
  return (
    <Fold title="Material nodes">
      <p className="lm-muted">Connect a color, checker, or noise node to the output. This drives the material when node mode is on.</p>
      <label className="lm-row"><input type="checkbox" checked={mat.useNodes} onChange={(e) => s.updateMaterial(mat.id, { useNodes: e.target.checked })} /> Use nodes</label>
      <div className="lm-nodes">
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
          {mat.links.map((l) => {
            const a = mat.nodes.find((n) => n.id === l.from);
            const b = mat.nodes.find((n) => n.id === l.to);
            if (!a || !b) return null;
            return <line key={l.id} x1={a.x + 140} y1={a.y + 20} x2={b.x} y2={b.y + 20} stroke="currentColor" strokeWidth="1.5" opacity="0.45" />;
          })}
        </svg>
        {mat.nodes.map((n) => (
          <div key={n.id} className="lm-node" style={{ left: n.x, top: n.y }}>
            <strong>{n.type}</strong>
            {n.type === "color" && <input type="color" value={n.color} onChange={(e) => updateNode(mat.id, n.id, { color: e.target.value })} />}
            {(n.type === "noise" || n.type === "checker") && (
              <input className="lm-field" type="number" value={n.scale ?? 4} onChange={(e) => updateNode(mat.id, n.id, { scale: Number(e.target.value) })} />
            )}
            {n.type === "output" && <div className="lm-muted">result {baked.color}</div>}
          </div>
        ))}
      </div>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <button type="button" className="lm-mini" onClick={() => addNode(mat.id, "noise")}>Add noise</button>
        <button type="button" className="lm-mini" onClick={() => addNode(mat.id, "checker")}>Add checker</button>
        <button type="button" className="lm-mini" onClick={() => linkFirstColor(mat.id)}>Connect to output</button>
      </div>
    </Fold>
  );
}

function updateNode(matId: string, nodeId: string, patch: { color?: string; scale?: number }) {
  const mat = useLumen.getState().doc.materials.find((m) => m.id === matId);
  if (!mat) return;
  useLumen.getState().updateMaterial(matId, {
    nodes: mat.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
  });
}

function addNode(matId: string, type: "noise" | "checker") {
  const mat = useLumen.getState().doc.materials.find((m) => m.id === matId);
  if (!mat) return;
  useLumen.getState().updateMaterial(matId, {
    nodes: [...mat.nodes, {
      id: `n_${Math.random().toString(36).slice(2, 7)}`,
      type,
      x: 40,
      y: 110,
      scale: 6,
      colorA: "#1b1b24",
      colorB: "#d7b59a",
    }],
  });
}

function linkFirstColor(matId: string) {
  const mat = useLumen.getState().doc.materials.find((m) => m.id === matId);
  if (!mat) return;
  const from = mat.nodes.find((n) => n.type === "noise" || n.type === "checker" || n.type === "color");
  const to = mat.nodes.find((n) => n.type === "output");
  if (!from || !to) return;
  useLumen.getState().updateMaterial(matId, {
    useNodes: true,
    links: [...mat.links.filter((l) => l.input !== "color"), {
      id: `l_${Math.random().toString(36).slice(2, 6)}`,
      from: from.id,
      to: to.id,
      input: "color",
    }],
  });
}

function UvPanel() {
  const s = useLumen();
  const ref = useRef<HTMLCanvasElement>(null);
  const obj = s.doc.objects.find((o) => o.id === s.activeId && o.kind === "mesh");
  useEffect(() => {
    const canvas = ref.current;
    const mesh = obj?.geometryId ? s.doc.geometries[obj.geometryId]?.mesh : null;
    if (!canvas || !mesh) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#e87d0d";
    const uvs = mesh.uvs;
    mesh.faces.forEach((f, fi) => {
      ctx.beginPath();
      f.forEach((vi, c) => {
        const uv = uvs?.[fi]?.[c] ?? [mesh.pos[vi * 3], mesh.pos[vi * 3 + 2]];
        const x = (uv[0] + 2) * 40;
        const y = (uv[1] + 2) * 40;
        if (c === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.closePath();
      ctx.stroke();
    });
  }, [obj, s.revision, s.doc]);
  return (
    <Fold title="UV">
      <p className="lm-muted">Box unwrap projects each face from its strongest axis. Drag-editing individual UVs is not included; the unwrap is real and used by textures.</p>
      <canvas ref={ref} className="lm-uv" width={320} height={180} />
      <button type="button" className="lm-chip" onClick={() => {
        if (!obj?.geometryId) return;
        const mesh = s.doc.geometries[obj.geometryId].mesh;
        s.beginChange();
        s.writeMesh(boxUnwrap(mesh));
        s.setStatus("Box-unwrapped the active mesh.");
      }}>Box unwrap</button>
    </Fold>
  );
}

function Timeline({ onPlay }: { onPlay: () => void }) {
  const s = useLumen();
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  const start = s.doc.settings.frameStart;
  const end = s.doc.settings.frameEnd;
  return (
    <div className="lm-time" style={{ height: 150 }}>
      <div className="lm-time-bar">
        <button type="button" className="lm-iconbtn" onClick={onPlay}>{s.playing ? <Pause size={14} /> : <Play size={14} />}</button>
        {obj?.clipName && <select className="lm-field" aria-label="Animation clip" value={obj.clipName} onChange={e=>s.switchClip(e.target.value)}>
          {[obj.clipName,...(obj.otherClips??[]).map(c=>c.name)].map(name=><option key={name}>{name}</option>)}
        </select>}
        <span className="lm-muted">{s.frame}</span>
        <input style={{ flex: 1 }} type="range" min={start} max={end} value={s.frame} onChange={(e) => s.setFrame(Number(e.target.value))} />
        <button type="button" className="lm-mini" onClick={s.addKeyframe}>Keyframe</button>
        <button type="button" className="lm-mini" onClick={() => s.deleteKeyframe()}>Delete key</button>
        <select aria-label="Playback speed" className="lm-field" value={s.speed} onChange={e=>s.patchUi({speed:Number(e.target.value)})}>{[0.25,0.5,1,1.5,2,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
        <label className="lm-muted">fps</label>
        <input className="lm-field" style={{ width: 64 }} type="number" value={s.doc.settings.fps} onChange={(e) => {
          s.doc.settings.fps = Math.max(1, Math.min(240, Number(e.target.value)));
          useLumen.setState({ revision: s.revision + 1 });
        }} />
        <label className="lm-row"><input type="checkbox" checked={s.loopAnim} onChange={(e) => s.patchUi({ loopAnim: e.target.checked })} /> Loop</label>
      </div>
      <div className="lm-time-body">
        <div className="lm-keys">
          {obj?.keyframes.filter((k) => !k.boneId).map((k) => (
            <button key={k.frame} type="button" className="lm-key" style={{ left: `${((k.frame - start) / (end - start)) * 100}%` }} title={`Frame ${k.frame}`} onClick={() => s.setFrame(k.frame)} />
          ))}
        </div>
        <Graph />
      </div>
    </div>
  );
}

function Graph() {
  const s = useLumen();
  const ref = useRef<HTMLCanvasElement>(null);
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = "#3a3a3a";
    ctx.strokeRect(0, 0, canvas.width, canvas.height);
    const keys = obj?.keyframes.filter((k) => k.position) ?? [];
    const colors = ["#e87d0d", "#8fce6a", "#d7d2c8"];
    for (const k of keys) {
      const x = ((k.frame - s.doc.settings.frameStart) / (s.doc.settings.frameEnd - s.doc.settings.frameStart)) * canvas.width;
      (k.position ?? [0, 0, 0]).forEach((v, axis) => {
        ctx.fillStyle = colors[axis];
        ctx.beginPath();
        ctx.arc(x, canvas.height / 2 - v * 12, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }
  }, [obj, s.frame, s.revision, s.doc.settings]);
  return <canvas ref={ref} className="lm-graph" width={640} height={90} />;
}

function AddDialog({ onClose }: { onClose: () => void }) {
  const s = useLumen();
  return (
    <div className="lm-overlay" onClick={onClose}>
      <div className="lm-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Add</h2>
        <div className="lm-presets">
          <AddBtn icon={<Box size={16} />} label="Cube" onClick={() => { s.addPrimitive("cube"); onClose(); }} />
          <AddBtn icon={<Circle size={16} />} label="Sphere" onClick={() => { s.addPrimitive("sphere"); onClose(); }} />
          <AddBtn icon={<Cylinder size={16} />} label="Cylinder" onClick={() => { s.addPrimitive("cylinder"); onClose(); }} />
          <AddBtn icon={<Cone size={16} />} label="Cone" onClick={() => { s.addPrimitive("cone"); onClose(); }} />
          <AddBtn icon={<Square size={16} />} label="Plane" onClick={() => { s.addPrimitive("plane"); onClose(); }} />
          <AddBtn icon={<Waves size={16} />} label="Torus" onClick={() => { s.addPrimitive("torus"); onClose(); }} />
          <AddBtn icon={<Pill size={16} />} label="Capsule" onClick={() => { s.addPrimitive("capsule"); onClose(); }} />
          <AddBtn icon={<Box size={16} />} label="Rounded box" onClick={() => { s.addPrimitive("rounded"); onClose(); }} />
          <AddBtn icon={<Sun size={16} />} label="Sun" onClick={() => { s.addLight("directional"); onClose(); }} />
          <AddBtn icon={<Lightbulb size={16} />} label="Point" onClick={() => { s.addLight("point"); onClose(); }} />
          <AddBtn icon={<Lightbulb size={16} />} label="Spot" onClick={() => { s.addLight("spot"); onClose(); }} />
          <AddBtn icon={<Sun size={16} />} label="Area" onClick={() => { s.addLight("area"); onClose(); }} />
          <AddBtn icon={<Camera size={16} />} label="Camera" onClick={() => { s.addCamera(); onClose(); }} />
          <AddBtn icon={<Bone size={16} />} label="Armature" onClick={() => { s.addArmature(); onClose(); }} />
        </div>
      </div>
    </div>
  );
}

function AddBtn({ icon, label, onClick }: { icon: ReactNode; label: string; onClick: () => void }) {
  return <button type="button" className="lm-row" onClick={onClick}>{icon} {label}</button>;
}

function ExportDialog({ view, onClose }: { view: RefObject<ViewportApi | null>; onClose: () => void }) {
  const s = useLumen();
  const [transparent,setTransparent] = useState(false);
  const [scale,setScale] = useState(2);
  const [onlySelected, setOnlySelected] = useState(false);
  const ids = onlySelected ? s.selectedIds : undefined;
  const count = s.doc.objects.filter(o => o.visible && o.kind === "mesh" && (!ids || ids.includes(o.id))).length;
  const [failure, setFailure] = useState("");
  const run = async (fn: () => Promise<void> | void) => {
    try {
      setFailure("");
      await fn();
      s.setStatus("Export finished.");
    } catch (err) {
      setFailure(err instanceof Error ? err.message : "Export failed");
    }
  };
  return (
    <div className="lm-overlay" onClick={onClose}>
      <div className="lm-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Save and export</h2>
        <p className="lm-muted">Save a .lumen project to keep the whole scene editable. PNG captures the viewport.</p>
        <label><input type="checkbox" checked={onlySelected} onChange={e => setOnlySelected(e.target.checked)} /> Selected meshes only</label>
        <p>{count} visible {count === 1 ? "mesh" : "meshes"} for 3D export</p>
        <p className="lm-muted">Mesh exports omit lights and cameras. GLB and glTF support four joint influences per vertex, preserve parenting and include basic materials, base and normal maps and object keys. Smooth easing becomes linear. Procedural nodes are omitted.</p>
        <p className="lm-muted">OBJ, STL and PLY bake static poses, flatten parenting and omit textures and animation. STL also drops UVs. OBJ has no companion MTL.</p>
        {failure && <p role="alert">{failure}</p>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <button type="button" className="lm-chip" onClick={() => saveProject(s.doc)}><Download size={14} /> Lumen project</button>
          <button type="button" className="lm-chip" disabled={!count} onClick={() => run(() => exportGLTF(s.doc, true, ids))}>GLB</button>
          <button type="button" className="lm-chip" disabled={!count} onClick={() => run(() => exportGLTF(s.doc, false, ids))}>glTF</button>
          <button type="button" className="lm-chip" disabled={!count} onClick={() => run(() => exportOBJ(s.doc, ids))}>OBJ</button>
          <button type="button" className="lm-chip" disabled={!count} onClick={() => run(() => exportSTL(s.doc, ids))}>STL</button>
          <button type="button" className="lm-chip" disabled={!count} onClick={() => run(() => exportPLY(s.doc, ids))}>PLY</button>
        </div>
        <div className="lm-row">
          <select className="lm-field" aria-label="PNG scale" value={scale} onChange={e=>setScale(Number(e.target.value))}>{[0.5,1,2,3,4].map(n=><option key={n} value={n}>{n}×</option>)}</select>
          <label><input type="checkbox" checked={transparent} onChange={()=>setTransparent(!transparent)}/> Transparent</label>
          <button type="button" className="lm-chip" onClick={() => run(()=>view.current?.capturePNG(scale,transparent))}>PNG render</button>
        </div>
      </div>
    </div>
  );
}

function ShortcutDialog({ onClose }: { onClose: () => void }) {
  const rows: [string, string][] = [
    ["Tab", "Object / Edit"],
    ["G R S", "Move, rotate, scale"],
    ["E I K", "Extrude, inset, knife"],
    ["A", "Select all"],
    ["X", "Delete"],
    ["Shift D", "Duplicate"],
    ["Ctrl J", "Join"],
    ["F", "Frame"],
    ["B / L", "Box / lasso select"],
    ["Numpad 1 3 7", "Front, right, top"],
    ["Ctrl + numpad", "Back, left, bottom"],
    ["Numpad 5", "Ortho toggle"],
    ["Ctrl K", "Search"],
    ["Ctrl Z", "Undo"],
  ];
  return (
    <div className="lm-overlay" onClick={onClose}>
      <div className="lm-dialog" onClick={(e) => e.stopPropagation()}>
        <h2>Shortcuts</h2>
        {rows.map(([k, v]) => (
          <div key={k} className="lm-row">
            <strong style={{ width: 120 }}>{k}</strong>
            <span className="lm-muted">{v}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function buildCommands(view: RefObject<ViewportApi | null>) {
  return [
    { id: "add-cube", label: "Add cube", run: () => useLumen.getState().addPrimitive("cube") },
    { id: "add-sphere", label: "Add sphere", run: () => useLumen.getState().addPrimitive("sphere") },
    { id: "frame", label: "Frame selection", run: () => view.current?.frameSelection() },
    { id: "undo", label: "Undo", run: () => useLumen.getState().undo() },
    { id: "extrude", label: "Extrude selected faces", run: () => useLumen.getState().applyExtrude(0.4) },
    { id: "bevel", label: "Bevel object", run: () => useLumen.getState().applyBevel(0.1) },
    { id: "subdiv", label: "Subdivide", run: () => useLumen.getState().applySubdiv() },
    { id: "render", label: "Rendered view", run: () => useLumen.getState().patchUi({ shading: "rendered" }) },
    { id: "box", label: "Box select", run: () => useLumen.getState().patchUi({ tool: "select", selectMode: "box" as SelectMode }) },
    { id: "lasso", label: "Lasso select", run: () => useLumen.getState().patchUi({ tool: "select", selectMode: "lasso" as SelectMode }) },
    { id: "ortho", label: "Toggle orthographic", run: () => useLumen.getState().patchUi({ ortho: !useLumen.getState().ortho }) },
    { id: "export", label: "Export…", run: () => useLumen.getState().patchUi({ modal: "export" }) },
    { id: "save", label: "Save project", run: () => saveProject(useLumen.getState().doc) },
    {
      id: "smooth-worker",
      label: "Smooth mesh (worker if large)",
      run: () => {
        void (async () => {
          const st = useLumen.getState();
          const obj = st.doc.objects.find((o) => o.id === st.activeId);
          if (!obj?.geometryId) return;
          st.beginChange();
          const mesh = await heavySmooth(st.doc.geometries[obj.geometryId].mesh, 0.5, 2);
          st.writeMesh(mesh);
        })();
      },
    },
    {
      id: "weld-worker",
      label: "Weld mesh (worker if large)",
      run: () => {
        void (async () => {
          const st = useLumen.getState();
          const obj = st.doc.objects.find((o) => o.id === st.activeId);
          if (!obj?.geometryId) return;
          st.beginChange();
          st.writeMesh(await heavyWeld(st.doc.geometries[obj.geometryId].mesh, 0.001));
        })();
      },
    },
  ];
}

function installDrop() {
  const onDrop = async (e: DragEvent) => {
    e.preventDefault();
    const file = e.dataTransfer?.files?.[0];
    if (!file) return;
    const st = useLumen.getState();
    if (/\.(json|lumen)$/i.test(file.name)) {
      try {
        st.loadDoc(parseProject(await file.text()), "Opened project.");
      } catch (err) {
        st.setError(err instanceof Error ? err.message : "Open failed");
      }
      return;
    }
    try {
      const imported = await importFile(file, st.doc.settings.fps);
      const current = useLumen.getState();
      if (current.doc !== st.doc) throw Error("The scene changed while importing. Please retry.");
      current.beginChange();
      const doc = current.doc;
      for (const obj of imported.objects) {
        for (const key of obj.keyframes) doc.settings.frameEnd = Math.max(doc.settings.frameEnd, key.frame);
      }
      Object.assign(doc.geometries, imported.geometries);
      doc.materials.push(...imported.materials);
      doc.objects.push(...imported.objects);
      useLumen.setState({
        revision: current.revision + 1,
        status: imported.note,
        activeId: imported.objects[0]?.id ?? st.activeId,
        selectedIds: imported.objects.map((o) => o.id),
      });
    } catch (err) {
      st.setError(err instanceof Error ? err.message : "Import failed");
    }
  };
  const onDrag = (e: DragEvent) => e.preventDefault();
  window.addEventListener("dragover", onDrag);
  window.addEventListener("drop", onDrop);
  return () => {
    window.removeEventListener("dragover", onDrag);
    window.removeEventListener("drop", onDrop);
  };
}
