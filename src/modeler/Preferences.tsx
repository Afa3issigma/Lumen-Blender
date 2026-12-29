import { useState } from "react";

const actions = {
  f: "Frame",
  g: "Move",
  r: "Rotate",
  s: "Scale",
  e: "Extrude",
  i: "Inset",
  k: "Knife",
  a: "Select all",
  x: "Delete",
  b: "Box select",
  l: "Lasso",
};
const initial = Object.fromEntries(Object.keys(actions).map((k) => [k, k]));
let keys: Record<string, string> = initial;
try {
  keys = JSON.parse(localStorage.getItem("lumen.keys") ?? "null") ?? initial;
} catch {}
export function shortcut(event: KeyboardEvent) {
  const key = event.key.toLowerCase();
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || key.length !== 1) return key;
  return Object.keys(keys).find((k) => keys[k] === key) ?? (key in initial ? "" : key);
}
export function Bindings() {
  const [current, set] = useState(keys);
  function update(next: Record<string, string>) {
    keys = next;
    set(keys);
    localStorage.setItem("lumen.keys", JSON.stringify(next));
  }
  return (
    <details className="lm-fold">
      <summary>Customize single keys</summary>
      <p>Assigning a used letter swaps actions. Modeling keys follow the Blender keys preference.</p>
      {Object.entries(actions).map(([k, label]) => (
        <label className="lm-row" key={k}>
          {label}
          <select
            className="lm-field"
            style={{ width: 70 }}
            value={current[k]}
            onChange={(e) => {
              const v = e.target.value,
                other = Object.keys(keys).find((x) => keys[x] === v);
              update({ ...keys, ...(other ? { [other]: keys[k] } : {}), [k]: v });
            }}
          >
            {[..."abcdefghijklmnopqrstuvwxyz"].map((x) => (
              <option key={x} value={x}>
                {x.toUpperCase()}
              </option>
            ))}
          </select>
        </label>
      ))}
      <button className="lm-chip" onClick={() => update(initial)}>
        Reset keys
      </button>
    </details>
  );
}
export function Theme() {
  const [color, set] = useState(() => localStorage.getItem("lumen.accent") || "#e87d0d");
  const [surface, background] = useState(() => localStorage.getItem("lumen.surface") || "#2b2b2b");
  function change(accent: string, panel: string) {
    set(accent);
    background(panel);
    localStorage.setItem("lumen.accent", accent);
    localStorage.setItem("lumen.surface", panel);
    applyTheme();
  }
  return (
    <details className="lm-fold">
      <summary>Appearance</summary>
      <label className="lm-row">
        Accent
        <input type="color" value={color} onChange={(e) => change(e.target.value, surface)} />
      </label>
      <label className="lm-row">
        Panel
        <input type="color" value={surface} onChange={(e) => change(color, e.target.value)} />
      </label>
      <button className="lm-chip" onClick={() => change("#e87d0d", "#2b2b2b")}>
        Default colors
      </button>
    </details>
  );
}
export function applyTheme() {
  const style = document.documentElement.style;
  for (const k of ["accent", "surface"]) {
    const value = localStorage.getItem("lumen." + k);
    if (value && /^#[a-f0-9]{6}$/i.test(value)) {
      style.setProperty("--color-" + k, value);
      if (k === "accent") style.setProperty("--color-primary", value);
    }
  }
}
