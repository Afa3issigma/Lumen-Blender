import { simplify } from "./simplify";
self.onmessage = async (e) => {
  try {
    self.postMessage({ levels: await simplify(e.data.mesh, e.data.ratios) });
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
