import { useState, useEffect, useRef, useMemo, type PointerEvent } from "react";
import { useLumen } from "./store";
import { boxUnwrap, type PolyMesh } from "./mesh";
import { unwrap, islands, transformUV } from "./uv";

export function UVEditor() {
  const s = useLumen(),
    obj = s.doc.objects.find((o) => o.id === s.activeId);
  const m = obj?.geometryId ? s.doc.geometries[obj.geometryId]?.mesh : undefined;
  const map = s.doc.materials.find((x) => x.id === obj?.materialId)?.mapUrl;
  const canvas = useRef<HTMLCanvasElement>(null),
    drag = useRef<{ start: number[]; m: PolyMesh; faces: number[] } | null>(null);
  const [face, select] = useState(-1),
    [single, setSingle] = useState(false);
  const groups = useMemo(() => (m?.uvs ? islands(m) : []), [m]);
  const selection = groups.find((g) => g.includes(face))
    ? single
      ? [face]
      : groups.find((g) => g.includes(face))!
    : [];
  const path = (loop: number[][]) => {
    const p = new Path2D();
    loop.forEach(([u, v]) => p.lineTo(u * 512, (1 - v) * 512));
    p.closePath();
    return p;
  };
  function draw(mesh?: PolyMesh, faces = selection) {
    const ctx = canvas.current?.getContext("2d");
    if (!ctx) return;
    ctx.clearRect(0, 0, 512, 512);
    const active = new Set(faces);
    ctx.lineWidth = 2;
    mesh?.uvs?.forEach((loop, i) => {
      const shape = path(loop);
      ctx.strokeStyle = active.has(i) ? "#ff9d37" : "#96c8e8";
      if (active.has(i)) {
        ctx.fillStyle = "#ff8f174d";
        ctx.fill(shape);
      }
      ctx.stroke(shape);
    });
  }
  useEffect(() => {
    draw(m);
  }, [m, single, face]);
  if (!m) return <p>Select a mesh.</p>;
  const xy = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height];
  };
  const apply = (angle: number, scale: number) =>
    s.editMesh((m) => transformUV(m, selection, 0, 0, angle, scale), "Adjusted UV layout.");
  return (
    <div className="lm-block">
      <b>UV editor</b>
      <p className="lm-muted">
        Mark seams in Edit → Edge. Smart unwrap groups faces by projection and packs the charts. Drag to move.
      </p>
      <button className="lm-chip on" onClick={() => s.editMesh(unwrap, "Packed UV islands.")}>
        Smart unwrap
      </button>
      <button className="lm-chip" onClick={() => s.editMesh(boxUnwrap, "Box unwrap.")}>
        Box unwrap
      </button>
      <p>
        {groups.length} islands · {m.seams?.length ?? 0} seams
      </p>
      <canvas
        className="lm-atlas"
        ref={canvas}
        width="512"
        height="512"
        style={{ backgroundImage: map ? 'url("' + map + '")' : undefined }}
        onPointerDown={(e) => {
          const [x, y] = xy(e),
            ctx = canvas.current!.getContext("2d")!;
          const i = m.uvs?.findIndex((f) => ctx.isPointInPath(path(f), x * 512, y * 512)) ?? -1;
          select(i);
          if (i < 0) return;
          drag.current = { m, faces: single ? [i] : groups.find((g) => g.includes(i))!, start: [x, y] };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d) return;
          const [x, y] = xy(e);
          draw(transformUV(d.m, d.faces, x - d.start[0], d.start[1] - y), d.faces);
        }}
        onPointerCancel={() => {
          drag.current = null;
          draw(m);
        }}
        onPointerUp={(e) => {
          const d = drag.current;
          if (!d) return;
          drag.current = null;
          const [x, y] = xy(e);
          const dx = x - d.start[0],
            dy = d.start[1] - y;
          if (Math.hypot(dx, dy) > 0.001) s.editMesh((m) => transformUV(m, d.faces, dx, dy), "Moved UVs.");
          else draw(m, d.faces);
        }}
      />
      <label className="lm-row">
        <input type="checkbox" checked={single} onChange={() => setSingle(!single)} /> Edit one face
      </label>
      {selection.length > 0 && (
        <>
          <button className="lm-chip" onClick={() => apply(Math.PI / 2, 1)}>
            Rotate 90°
          </button>
          <button className="lm-chip" onClick={() => apply(0, 0.9)}>
            Shrink
          </button>
          <button className="lm-chip" onClick={() => apply(0, 1 / 0.9)}>
            Grow
          </button>
        </>
      )}
    </div>
  );
}
