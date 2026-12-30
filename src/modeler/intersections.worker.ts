import { scanSurfaces } from "./intersections";
self.onmessage = ({ data }) => {
  try {
    self.postMessage({ findings: scanSurfaces(data) });
  } catch (e) {
    self.postMessage({ error: (e as Error).message });
  }
};
