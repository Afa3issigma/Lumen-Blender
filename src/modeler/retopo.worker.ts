import { retopologize } from "./retopo";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ mesh: retopologize(data.mesh, data.target) });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
