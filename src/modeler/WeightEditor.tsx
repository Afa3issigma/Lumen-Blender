import { useState } from "react";
import { useLumen } from "./store";
import { influences } from "./skin";
import type { SceneObject } from "./types";

export function WeightEditor({ obj }: { obj: SceneObject }) {
  const s = useLumen();
  const [chosen, setChosen] = useState("");
  const [weight, setWeight] = useState(0.5);
  const joints =
    obj.jointBinding?.joints.map((id) => ({ id, name: s.doc.objects.find((o) => o.id === id)?.name })) ??
    s.doc.objects.find((o) => o.id === obj.armatureId)?.bones ??
    [];
  const id = joints.some((j) => j.id === chosen) ? chosen : joints[0]?.id;
  if (!id) return null;
  const vertices = s.selVerts;
  return (
    <div>
      <div className="lm-label">Joint weights · {vertices.length} vertices</div>
      {vertices.length === 1 &&
        influences(obj, vertices[0]).map((w, i) => (
          <div key={i} className="lm-muted">
            {joints.find((j) => j.id === w.boneId)?.name} · {(100 * w.weight).toFixed(1)}%
          </div>
        ))}
      <select aria-label="Joint to weight" className="lm-field" value={id} onChange={(e) => setChosen(e.target.value)}>
        {joints.map((j) => (
          <option key={j.id} value={j.id}>
            {j.name}
          </option>
        ))}
      </select>
      <label className="lm-row">
        <input
          type="range"
          min="0"
          max="1"
          step="0.01"
          value={weight}
          onChange={(e) => setWeight(Number(e.target.value))}
        />
        {Math.round(weight * 100)}%
      </label>
      <button className="lm-chip" disabled={!vertices.length || obj.locked} onClick={() => s.assignWeight(id, weight)}>
        Set selected weights
      </button>
      <p className="lm-muted">Other joints share the remainder proportionally. Set 0% to remove an influence.</p>
    </div>
  );
}
