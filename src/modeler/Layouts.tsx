import { useState } from "react";
import { useLumen, type LumenState } from "./store";
type Layout = Pick<
  LumenState,
  "rightTab" | "shading" | "ortho" | "timelineOpen" | "showGrid" | "workspace" | "inset"
> & { width: number; name: string };
const key = "lumen.layouts";
function read(): Layout[] {
  try {
    const list = JSON.parse(localStorage.getItem(key) ?? "[]");
    return Array.isArray(list) ? list.filter((v) => v?.name && Number.isFinite(v.width)) : [];
  } catch {
    return [];
  }
}
export function Layouts({
  width,
  resize,
  workspace,
  close,
}: {
  width: number;
  resize: (n: number) => void;
  workspace: (id: Layout["workspace"]) => void;
  close: () => void;
}) {
  const s = useLumen(),
    [list, set] = useState(read);
  function write(next: Layout[]) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
      set(next);
    } catch {
      s.setError("Could not save layouts on this browser.");
    }
  }
  function save() {
    const name = prompt("Layout name")?.trim();
    if (!name) return;
    const { rightTab, shading, ortho, timelineOpen, showGrid, workspace, inset } = s;
    write([
      ...list.filter((x) => x.name !== name),
      { name, width, rightTab, shading, ortho, timelineOpen, showGrid, workspace, inset },
    ]);
    close();
  }
  function restore(x: Layout) {
    workspace(x.workspace);
    resize(Math.min(x.width, Math.max(240, window.innerWidth - 390), 520));
    s.patchUi({
      rightTab: x.rightTab,
      shading: x.shading,
      ortho: x.ortho,
      timelineOpen: x.timelineOpen,
      showGrid: x.showGrid,
      inset: s.doc.objects.some((o) => o.id === x.inset) ? x.inset : undefined,
    });
    close();
  }
  if (s.trial) return null;
  return (
    <>
      <button className="lm-row" onClick={save}>
        Save layout…
      </button>
      {list.map((x) => (
        <div key={x.name} className="lm-row">
          <button style={{ flex: 1, textAlign: "left" }} onClick={() => restore(x)}>
            Load {x.name}
          </button>
          <button title={"Forget " + x.name} onClick={() => write(list.filter((v) => v !== x))}>
            ×
          </button>
        </div>
      ))}
      <button
        className="lm-row"
        onClick={() =>
          restore({
            name: "Default",
            width: 300,
            workspace: "layout",
            rightTab: "scene",
            timelineOpen: false,
            ortho: false,
            showGrid: true,
            shading: "solid",
          })
        }
      >
        Reset layout
      </button>
    </>
  );
}
