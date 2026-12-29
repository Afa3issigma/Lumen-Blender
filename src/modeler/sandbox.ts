import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

export async function execute(data: { objects: unknown[]; code: string }) {
  const module = await newQuickJSWASMModuleFromVariant(variant);
  const end = performance.now() + 1500;
  const result = module.evalCode(
    `
        "use strict";
        const queue = [];
        const lumen = {objects: ${JSON.stringify(data.objects)}};
        for (const op of ["generate","color","keyframe","primitive","mesh","move","rotate","scale","rename","vertices","log"]) {
          lumen[op] = (...args) => queue.push([op,...args]);
        }
        const console = {log:lumen.log};
        (() => {\n${data.code}\n})();
        JSON.stringify(queue)
      `,
    { memoryLimitBytes: 33554432, maxStackSizeBytes: 524288, shouldInterrupt: () => performance.now() > end },
  );
  if (typeof result !== "string" || result.length > 4000000) throw Error("Invalid or oversized script result.");
  return JSON.parse(result) as unknown;
}
