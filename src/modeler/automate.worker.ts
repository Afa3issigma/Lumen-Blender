import { runCommands } from "./automate";
import { execute } from "./sandbox";
self.onmessage = async ({ data }) => {
  try {
    const start = performance.now();
    const commands = await execute({ ...data, materials: data.doc.materials });
    const ready = performance.now();
    self.postMessage({ progress: "Applying commands…" });
    const result = await runCommands(data.doc, commands, (progress) => self.postMessage({ progress }));
    result.log.push(
      "Script " + Math.round(ready - start) + " ms · scene " + Math.round(performance.now() - ready) + " ms",
    );
    self.postMessage(result);
  } catch (error) {
    const message =
      error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
    self.postMessage({
      error: message.includes("interrupted") ? "Script exceeded the execution time limit." : message,
    });
  }
};
