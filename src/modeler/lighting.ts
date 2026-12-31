import { Matrix4, Euler, Vector3 } from "three";
import { uid, type SceneObject, type Doc, type Vec3 } from "./types";

type Lamp = [Vec3, string, number];
export const rigs: Record<string, Lamp[]> = {
  Softbox: [
    [[-3, 4, 4], "#fff4e5", 26],
    [[4, 2, 2], "#d9eaff", 14],
    [[0, 3, -3], "#ffffff", 22],
  ],
  "Golden hour": [
    [[-4, 1, -2], "#ff8a40", 44],
    [[2, 3, 3], "#92bcff", 11],
    [[4, 1, -2], "#ffd89b", 16],
  ],
  Neon: [
    [[-3, 1, 1], "#45deff", 32],
    [[3, 1, 0], "#ff388e", 32],
    [[0, 4, -2], "#b78aff", 25],
  ],
};
export function studioRig(doc: Doc, name: string) {
  if (!Object.hasOwn(rigs, name)) throw Error("Choose a Studio lighting preset.");
  rigs[name].forEach(([offset, color, intensity], index) => {
    const role = ["Key", "Fill", "Rim"][index];
    let light = doc.objects.find((o) => o.kind === "light" && o.metadata?.lumenStudioLamp === role);
    if (light && (light.locked || light.parentId || light.keyframes.length || light.otherClips?.length))
      throw Error("Unlock and unparent Studio lights and clear their animation before replacing the preset.");
    const target = new Vector3(...doc.cursor);
    const at = target.clone().add(new Vector3(...offset));
    const rot = new Euler().setFromRotationMatrix(new Matrix4().lookAt(at, target, new Vector3(0, 1, 0)));
    if (!light) {
      light = {
        id: uid("obj"),
        name: "Studio " + role,
        kind: "light",
        metadata: { lumenStudioLamp: role },
        position: [0, 0, 0],
        rotation: [0, 0, 0],
        scale: [1, 1, 1],
        parentId: null,
        visible: true,
        locked: false,
        smooth: false,
        modifiers: [],
        keyframes: [],
      };
      doc.objects.push(light);
    }
    light.position = at.toArray();
    light.rotation = [rot.x, rot.y, rot.z];
    light.visible = true;
    light.light = "area";
    light.lightIntensity = intensity;
    light.lightColor = color;
  });
}

const ranges: Record<string, [number, number]> = {
  fov: [1, 175],
  focus: [0.001, 100000],
  aperture: [0, 1],
  lightAngle: [0.001, Math.PI / 2],
  lightIntensity: [0, 1e6],
  lightDistance: [0, 1e6],
  lightDecay: [0, 10],
};
export function configureShot(o: SceneObject, kind: "camera" | "light", settings: unknown) {
  if (
    o.kind !== kind ||
    !settings ||
    typeof settings !== "object" ||
    Array.isArray(settings) ||
    !Object.keys(settings).length
  )
    throw Error("Select a " + kind + " and provide settings.");
  const {target,...rest}=settings as Record<string,unknown>
  for (const [field, value] of Object.entries(rest)) {
    if (field === "position" || field === "rotation") {
      if (!Array.isArray(value) || value.length !== 3 || !value.every(Number.isFinite))
        throw Error("Use three finite values.");
      o[field] = [...value] as Vec3;
    } else if (kind === "light" && field === "lightColor" && typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value))
      o.lightColor = value;
    else if (
      kind === "light" &&
      field === "light" &&
      typeof value === "string" &&
      ["area", "spot", "ambient", "directional", "point"].includes(value)
    )
      o.light = value as SceneObject["light"];
    else {
      if (!Object.hasOwn(ranges, field) || field.startsWith("light") !== (kind === "light"))
        throw Error("Invalid " + kind + " setting " + field);
      const [lo, hi] = ranges[field];
      if (typeof value !== "number" || !Number.isFinite(value) || value < lo || value > hi)
        throw Error(field + " must be within " + lo + "–" + hi);
      Object.assign(o, { [field]: value });
    }
  }
  if(target!==undefined){
    if(kind!=="camera"||!Array.isArray(target)||target.length!==3||!target.every(Number.isFinite))throw Error("Use a camera target in parent coordinates.")
    const rot=new Euler().setFromRotationMatrix(new Matrix4().lookAt(new Vector3(...o.position),new Vector3(...target),new Vector3(0,1,0)))
    o.rotation=[rot.x,rot.y,rot.z]
  }
}
