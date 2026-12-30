import { inspectExport } from "./exportAudit";
self.onmessage = ({ data }) => {
  try {
    let last = -1;
    const result = inspectExport(data.doc, data.ids, (done, total) => {
      const percent = Math.floor((done * 100) / total);
      if (last !== percent) self.postMessage({ done, total });
      last = percent;
    });
    self.postMessage({ result });
  } catch (error) {
    self.postMessage({ error: String(error) });
  }
};
