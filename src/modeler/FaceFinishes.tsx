import { useState } from "react";
import { assignFaces } from "./finishes";
import { useLumen } from "./store";
import { MATERIAL_PRESETS, makeMaterial } from "./materials";
import { uid } from "./types";
import { imageFile } from "./Surface";
import { projectDecal } from "./projectDecal";

export function FaceFinishes() {
  const s = useLumen(),
    [choice, set] = useState("p:Gold"),
    [width, resize] = useState(1),
    [angle, rotate] = useState(0);
  const obj = s.doc.objects.find((o) => o.id === s.activeId);
  if (!obj?.geometryId) return null;
  const selected = s.mode === "edit" && s.elem === "face" ? s.selFaces : [];
  function assign(clear = false) {
    s.editDoc(
      (doc) => {
        const o = doc.objects.find((o) => o.id === obj!.id)!;
        if (clear) {
          delete o.faceMaterials;
          return;
        }
        const preset = MATERIAL_PRESETS.find((p) => "p:" + p.name === choice);
        const mat = preset ? makeMaterial(preset.name, preset.patch) : undefined;
        if (mat) doc.materials.push(mat);
        assignFaces(doc, o, selected, mat?.id ?? (choice || undefined));
      },
      clear ? "Cleared face finishes." : "Updated selected faces.",
    );
    s.patchUi({ shading: "material" });
  }
  return (
    <div className="lm-block">
      <b>Face finishes · {selected.length} selected</b>
      <select aria-label="Face finish" className="lm-field" value={choice} onChange={(e) => set(e.target.value)}>
        <option value="">Restore base material</option>
        <optgroup label="New finish">
          {MATERIAL_PRESETS.map((p) => (
            <option key={p.name} value={"p:" + p.name}>
              {p.name}
            </option>
          ))}
        </optgroup>
        <optgroup label="Project materials">
          {s.doc.materials.map((m) => (
            <option key={m.id} value={m.id}>
              {m.name}
            </option>
          ))}
        </optgroup>
      </select>
      <button className="lm-chip on" disabled={!selected.length} onClick={() => assign()}>
        Assign to faces
      </button>
      {obj.faceMaterials && (
        <button className="lm-chip" onClick={() => assign(true)}>
          Clear face finishes
        </button>
      )}
      {!selected.length && <p className="lm-muted">Select faces in Edit mode first.</p>}
      {obj.faceMaterials && <p>Apply topology changes before assigning finishes. Use GLB for export.</p>}
      <details>
        <summary>Project image decal</summary>
        <p>Choose one face as the centre. The decal follows object transforms as a separate mesh.</p>
        <label className="lm-row">
          Width
          <input
            className="lm-field"
            type="number"
            min=".001"
            step=".1"
            value={width}
            onChange={(e) => resize(+e.target.value)}
          />
        </label>
        <label className="lm-row">
          Rotation {angle}°
          <input type="range" min="-180" max="180" value={angle} onChange={(e) => rotate(+e.target.value)} />
        </label>
        <label className="lm-chip">
          Choose image
          <input
            aria-label="Decal image"
            type="file"
            accept="image/*"
            disabled={selected.length !== 1 || width <= 0}
            hidden
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              e.target.value = "";
              try {
                const img = await imageFile(file);
                if (useLumen.getState().revision !== s.revision) throw Error("Scene changed. Choose the decal again.");
                s.editDoc((doc) => {
                  const parent = doc.objects.find((o) => o.id === obj.id)!;
                  if (
                    parent.modifiers.some((m) => m.enabled) ||
                    parent.skin ||
                    parent.jointBinding ||
                    parent.cache ||
                    parent.shapes?.length
                  )
                    throw Error("Project onto a static mesh with modifiers applied.");
                  const mesh = projectDecal(
                    doc.geometries[parent.geometryId!].mesh,
                    selected[0],
                    width,
                    img.height / img.width,
                    angle,
                  );
                  const mat = makeMaterial(file.name, { color: "#ffffff", mapUrl: img.src, opacity: 0.998 });
                  const geometryId = uid("geo");
                  doc.geometries[geometryId] = { mesh, rev: 1 };
                  doc.materials.push(mat);
                  doc.objects.push({
                    id: uid("obj"),
                    name: file.name,
                    kind: "mesh",
                    geometryId,
                    parentId: obj.id,
                    position: [0, 0, 0],
                    rotation: [0, 0, 0],
                    scale: [1, 1, 1],
                    smooth: false,
                    visible: true,
                    locked: false,
                    modifiers: [],
                    keyframes: [],
                    materialId: mat.id,
                  });
                }, "Projected decal.");
                s.patchUi({ shading: "material" });
              } catch (e) {
                s.setError(String(e));
              }
            }}
          />
        </label>
      </details>
    </div>
  );
}
