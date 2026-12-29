import { simulate } from "./physics";
import { particles } from "./effects";
self.onmessage = (e) => {
  try {
    self.postMessage(
      e.data.emitter ? { effect: particles(e.data.emitter, e.data.settings) } : { results: simulate(e.data) },
    );
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
