import { useState, useEffect } from "react";
import { useLumen } from "./store";
import { uid, type MaterialAsset, type MaterialNode } from "./types";
import { bakeMaterial, makeMaterial } from "./materials";
import { idbSet, idbGet } from "./io";

export function imageFile(file: File) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = reject;
    reader.onload = () => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(Error("Invalid image."));
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
export function ReferencePlane() {
  const s = useLumen();
  return (
    <label className="lm-chip">
      Import reference plane
      <input
        hidden
        type="file"
        accept="image/*"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          try {
            const img = await imageFile(file),
              w = img.width / img.height;
            const id = uid("obj"),
              geometryId = uid("geo");
            s.editDoc((doc) => {
              const mat = makeMaterial(file.name, { color: "#ffffff", mapUrl: img.src });
              doc.materials.push(mat);
              doc.geometries[geometryId] = {
                mesh: {
                  pos: [-w, -1, 0, w, -1, 0, w, 1, 0, -w, 1, 0],
                  faces: [[0, 1, 2, 3]],
                  uvs: [
                    [
                      [0, 0],
                      [1, 0],
                      [1, 1],
                      [0, 1],
                    ],
                  ],
                },
                rev: 1,
              };
              doc.objects.push({
                id,
                geometryId,
                kind: "mesh",
                name: file.name,
                materialId: mat.id,
                position: [...doc.cursor],
                rotation: [0, 0, 0],
                scale: [1, 1, 1],
                parentId: null,
                visible: true,
                locked: false,
                modifiers: [],
                smooth: false,
                keyframes: [],
              });
            }, "Added reference at cursor.");
            s.selectOnly(id);
            s.patchUi({ shading: "material", mode: "object" });
          } catch (err) {
            s.setError(String(err));
          }
        }}
      />
    </label>
  );
}

export function Surface({ mat }: { mat: MaterialAsset }) {
  const s = useLumen(),
    set = (patch: Partial<MaterialAsset>) => s.updateMaterial(mat.id, patch);
  const [library, load] = useState<MaterialAsset[]>();
  const [name, rename] = useState(mat.name);
  useEffect(() => {
    idbGet<MaterialAsset[]>("surface-library")
      .then((data) => load(data ?? []))
      .catch(() => s.setError("Material storage unavailable."));
  }, []);
  const save = async (items: MaterialAsset[]) => {
    try {
      await idbSet("surface-library", items);
      load(items);
    } catch {
      s.setError("Material library storage full.");
    }
  };
  return (
    <>
      <div className="lm-block">
        <label className="lm-row">
          Preview lighting
          <select
            value={s.previewLight}
            onChange={(e) => s.patchUi({ shading: "material", previewLight: e.target.value as typeof s.previewLight })}
          >
            <option value="studio">Neutral studio</option>
            <option value="warm">Warm side light</option>
            <option value="cool">Cool softbox</option>
          </select>
        </label>
      </div>
      <div className="lm-block">
        <b>Texture paint</b>
        <p className="lm-muted">
          Use UV → Smart unwrap first. Paint affects all users of this material. Node textures bake on the first stroke.
        </p>
        <button
          className="lm-chip on"
          onClick={() =>
            s.patchUi({
              paint: !(s.paint && s.mode === "material"),
              mode: "material",
              tool: "select",
              shading: "material",
            })
          }
        >
          {s.paint && s.mode === "material" ? "Stop painting" : "Paint on model"}
        </button>
        <input
          aria-label="Paint color"
          type="color"
          value={s.ink}
          onChange={(e) => s.patchUi({ ink: e.target.value, stamp: undefined })}
        />
        <label className="lm-row">
          {s.paintRadius}px
          <input
            type="range"
            min="1"
            max="128"
            value={s.paintRadius}
            onChange={(e) => s.patchUi({ paintRadius: +e.target.value })}
          />
        </label>
        <label className="lm-chip">
          Load decal
          <input
            type="file"
            hidden
            accept="image/*"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              if (file)
                try {
                  s.patchUi({
                    stamp: await imageFile(file),
                    paint: true,
                    mode: "material",
                    tool: "select",
                    shading: "material",
                  });
                } catch (err) {
                  s.setError(String(err));
                }
            }}
          />
        </label>
        {s.stamp && (
          <button className="lm-chip" onClick={() => s.patchUi({ stamp: undefined })}>
            Use brush
          </button>
        )}
        {mat.mapUrl && (
          <a className="lm-chip" download="base-color.png" href={mat.mapUrl}>
            Save color map
          </a>
        )}
      </div>
      <div className="lm-block">
        <b>Physical surface</b>
        {(["clearcoat", "clearcoatRoughness", "iridescence", "ior", "thickness"] as const).map((key) => (
          <label className="lm-row" key={key}>
            {key === "clearcoatRoughness" ? "Coat roughness" : key}{" "}
            {(mat[key] ?? (key === "ior" ? 1.45 : key === "thickness" ? 0.5 : 0)).toFixed(2)}
            <input
              type="range"
              min={key === "ior" ? 1 : 0}
              max={key === "ior" ? 2.33 : key === "thickness" ? 5 : 1}
              step=".01"
              value={mat[key] ?? (key === "ior" ? 1.45 : key === "thickness" ? 0.5 : 0)}
              onChange={(e) => set({ [key]: +e.target.value })}
            />
          </label>
        ))}
        <p className="lm-muted">Use grayscale images or packed roughness (green) and metalness (blue).</p>
        {(["mapUrl", "normalUrl", "roughnessUrl", "metalnessUrl", "emissionUrl"] as const).map((key, i) => (
          <div key={key} className="lm-row">
            <label className="lm-chip">
              {["Base color", "Normal", "Roughness", "Metallic", "Emission"][i]} map
              <input
                hidden
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    set({
                      [key]: (await imageFile(file)).src,
                      ...[
                        { color: "#ffffff", useNodes: false },
                        {},
                        { roughness: 1 },
                        { metalness: 1 },
                        { emission: "#ffffff", emissionIntensity: 1 },
                      ][i],
                    });
                  } catch (err) {
                    s.setError(String(err));
                  }
                }}
              />
            </label>
            {mat[key] && (
              <>
                <img width="26" height="26" alt="" src={mat[key]!} />
                <button className="lm-chip" onClick={() => set({ [key]: null })}>
                  Remove
                </button>
              </>
            )}
          </div>
        ))}
      </div>
      <div className="lm-block">
        <b>Local materials</b>
        <input className="lm-field" aria-label="Library name" value={name} onChange={(e) => rename(e.target.value)} />
        <button
          className="lm-chip"
          disabled={!library || !name.trim()}
          onClick={() => save([{ ...mat, name, id: uid("saved") }, ...library!])}
        >
          Save to library
        </button>
        {library?.map((item) => (
          <div className="lm-row" key={item.id}>
            <button className="lm-chip" onClick={() => set({ ...structuredClone(item), id: mat.id })}>
              {item.name}
            </button>
            <button className="lm-chip" onClick={() => save(library.filter((x) => x.id !== item.id))}>
              Remove
            </button>
          </div>
        ))}
      </div>
    </>
  );
}

export function ShaderEditor({ materialId }: { materialId: string }) {
  const s = useLumen(),
    mat = s.doc.materials.find((m) => m.id === materialId)!;
  const set = (patch: Partial<MaterialAsset>) => s.updateMaterial(mat.id, patch);
  const output = mat.nodes.find((n) => n.type === "output");
  if (!output)
    return (
      <button
        className="lm-chip"
        onClick={() => set({ nodes: [...mat.nodes, { type: "output", id: uid("node"), x: 0, y: 0 }] })}
      >
        Add output
      </button>
    );
  function update(node: MaterialNode, p: Partial<MaterialNode>) {
    set({ nodes: mat.nodes.map((n) => (n.id === node.id ? { ...n, ...p } : n)) });
  }
  const baked = bakeMaterial({ ...mat, useNodes: true });
  const preview = baked.mapCanvas?.toDataURL();
  return (
    <div className="lm-block">
      <b>Material graph</b>
      <label className="lm-row">
        <input type="checkbox" checked={mat.useNodes} onChange={() => set({ useNodes: !mat.useNodes })} /> Use nodes
      </label>
      {mat.nodes.map((node, i) =>
        node.type === "output" ? null : (
          <div className="lm-block" key={node.id}>
            <b>
              {i + 1} · {node.type}
            </b>
            <button
              className="lm-chip"
              onClick={() =>
                set({
                  nodes: mat.nodes.filter((n) => n.id !== node.id),
                  links: mat.links.filter((l) => l.from !== node.id && l.to !== node.id),
                })
              }
            >
              Remove
            </button>
            {node.type === "color" && (
              <input type="color" value={node.color} onChange={(e) => update(node, { color: e.target.value })} />
            )}
            {node.type === "value" && (
              <input
                type="range"
                min="0"
                max="1"
                step=".01"
                value={node.value}
                onChange={(e) => update(node, { value: +e.target.value })}
              />
            )}
            {["checker", "rings", "wave", "gradient", "noise"].includes(node.type) && (
              <>
                {(["colorA", "colorB"] as const).map((k) => (
                  <input key={k} type="color" value={node[k]} onChange={(e) => update(node, { [k]: e.target.value })} />
                ))}
                <label className="lm-row">
                  Scale
                  <input
                    type="number"
                    className="lm-field"
                    value={node.scale}
                    onChange={(e) => update(node, { scale: +e.target.value })}
                  />
                </label>
              </>
            )}
            {node.type === "mix" && (
              <>
                {[0, 1].map((slot) => (
                  <select
                    className="lm-field"
                    key={slot}
                    value={mat.links.filter((l) => l.to === node.id)[slot]?.from ?? ""}
                    onChange={(e) => {
                      const links = mat.links.filter((l) => l.to === node.id);
                      while (links.length < 2) links.push({ id: uid("node"), to: node.id, from: "", input: "color" });
                      links[slot] = { ...links[slot], from: e.target.value };
                      set({ links: [...mat.links.filter((l) => l.to !== node.id), ...links] });
                    }}
                  >
                    <option value="">Color {slot + 1}</option>
                    {mat.nodes.map(
                      (n, j) =>
                        ["color", "checker", "rings", "wave", "gradient", "noise"].includes(n.type) && (
                          <option key={n.id} value={n.id}>
                            {j + 1} · {n.type}
                          </option>
                        ),
                    )}
                  </select>
                ))}
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".01"
                  value={node.factor}
                  onChange={(e) => update(node, { factor: +e.target.value })}
                />
              </>
            )}
          </div>
        ),
      )}
      {(["color", "noise", "checker", "rings", "wave", "gradient", "mix", "value"] as const).map((type) => (
        <button
          key={type}
          className="lm-chip"
          onClick={() =>
            set({
              nodes: [
                ...mat.nodes,
                {
                  type,
                  id: uid("node"),
                  x: 0,
                  y: 0,
                  scale: 6,
                  factor: 0.5,
                  value: 0.5,
                  color: "#ffa042",
                  colorA: "#222222",
                  colorB: "#eeeeee",
                },
              ],
            })
          }
        >
          + {type}
        </button>
      ))}
      <div className="lm-block">
        <b>Output</b>
        {preview && (
          <div>
            <img src={preview} width={128} height={128} alt="Baked color preview" />
            <a className="lm-chip" download="lumen-pattern.png" href={preview}>
              Save pattern PNG
            </a>
          </div>
        )}
        {(["color", "roughness", "metalness"] as const).map((input) => (
          <label className="lm-row" key={input}>
            {input}
            <select
              className="lm-field"
              value={mat.links.find((l) => l.to === output.id && l.input === input)?.from ?? ""}
              onChange={(e) => {
                const links = mat.links.filter((l) => l.to !== output.id || l.input !== input);
                if (e.target.value) links.push({ from: e.target.value, id: uid("node"), to: output.id, input });
                set({ useNodes: true, links });
              }}
            >
              <option value="">Default</option>
              {mat.nodes.map(
                (n, i) =>
                  n.type !== "output" &&
                  (input === "color" ? n.type !== "value" : n.type === "value") && (
                    <option key={n.id} value={n.id}>
                      {i + 1} · {n.type}
                    </option>
                  ),
              )}
            </select>
          </label>
        ))}
        <button
          className="lm-chip"
          onClick={() =>
            set({
              useNodes: false,
              mapUrl: baked.mapCanvas?.toDataURL() ?? mat.mapUrl,
              color: baked.color,
              roughness: baked.roughness,
              metalness: baked.metalness,
              emission: baked.emission,
            })
          }
        >
          Bake to material
        </button>
      </div>
    </div>
  );
}
