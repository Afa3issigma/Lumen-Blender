import { folderMethods } from "./scriptFolders";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

export async function execute(data: { objects: unknown[]; folders?: unknown[]; code: string; timeout?: number }) {
  const module = await newQuickJSWASMModuleFromVariant(variant);
  const end = performance.now() + Math.min(5000, Math.max(100, data.timeout || 1500));
  const prefix = `
        "use strict";
        const queue = [];
        const lumen = {folders: ${JSON.stringify(data.folders ?? [])},objects: ${JSON.stringify(data.objects)}};
        for (const op of [...${JSON.stringify(folderMethods.map(([key]) => key))},"delete","uv","texture","mergeMeshes","clip","camera","light","modifier","boolean","parent","group","pivot","origin","finish","material","select","bevel","extrude","subdivide","duplicate","exportGLB","generate","color","keyframe","primitive","mesh","move","rotate","scale","rename","vertices","log"]) {
          lumen[op] = (...args) => {
            const caller = new Error().stack.split("\\n")[1] || "";
            const line = Number(/eval.js:(\\d+)/.exec(caller)?.[1]);
            return queue.push([[op,...args],line]);
          };
        }
        const console = {log:lumen.log};
        (() => {\n`;
  const offset = prefix.split("\n").length - 1;
  const result = module.evalCode(
    prefix +
      `${data.code}\n})();
        JSON.stringify(queue)
      `,
    { memoryLimitBytes: 33554432, maxStackSizeBytes: 524288, shouldInterrupt: () => performance.now() > end },
  );
  if (typeof result !== "string" || result.length > 4000000) throw Error("Invalid or oversized script result.");
  return JSON.parse(result).map(([command, line]: [unknown[], number]) => {
    if (!Array.isArray(command)) throw Error("Invalid script command.");
    if (line > offset) Object.defineProperty(command, "sourceLine", { value: line - offset });
    return command;
  }) as unknown;
}
