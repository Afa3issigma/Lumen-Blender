import { ready, reduceLevels } from "./simplify";
self.onmessage = async ({ data }) => {
  try {
    await ready;
    self.postMessage(reduceLevels(data.mesh, data.ratios, data.materials));
  } catch (err) {
    self.postMessage({ error: String(err) });
  }
};
