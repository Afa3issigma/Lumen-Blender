import { runCommands } from "./automate";
import { execute } from "./sandbox";
self.onmessage = async ({ data }) => {
  try {
    self.postMessage(await runCommands(data.doc, await execute(data)));
  } catch (error) {
    const message = error && typeof error === "object" && "message" in error ? String(error.message) : String(error);
    self.postMessage({
      error: message.includes("interrupted") ? "Script exceeded the execution time limit." : message,
    });
  }
};
