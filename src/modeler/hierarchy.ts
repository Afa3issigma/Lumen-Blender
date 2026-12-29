import type { SceneObject } from "./types";

export function ancestors(obj: SceneObject, byId: Map<string, SceneObject>) {
  const chain: SceneObject[] = [];
  const seen = new Set([obj.id]);
  let current = obj;
  while (current.parentId) {
    if (seen.has(current.parentId)) throw Error("Parenting would create a cycle.");
    const next = byId.get(current.parentId);
    if (!next) break;
    seen.add(next.id);
    chain.push(next);
    if (chain.length > 256) throw Error("Hierarchy exceeds 256 levels.");
    current = next;
  }
  return chain;
}
