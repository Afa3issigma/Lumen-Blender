import { folderMethods } from "./scriptFolders";
import variant from "@jitl/quickjs-singlefile-browser-release-sync";
import { newQuickJSWASMModuleFromVariant } from "quickjs-emscripten-core";

export async function execute(data: {
  objects: unknown[];
  folders?: unknown[];
  code: string;
  timeout?: number;
  memory?: number;
}) {
  const module = await newQuickJSWASMModuleFromVariant(variant);
  const end = performance.now() + Math.min(5000, Math.max(100, data.timeout || 1500));
  const prefix = `
        "use strict";
        const queue = [];
        const lumen = {folders: ${JSON.stringify(data.folders ?? [])},objects: ${JSON.stringify(data.objects)}};
        for (const op of [...${JSON.stringify(folderMethods.map(([key]) => key))},"renderViews","environment","generateLODs","useLOD","loft","sweep","delete","uv","texture","mergeMeshes","clip","camera","light","modifier","boolean","parent","group","pivot","origin","finish","material","select","bevel","extrude","subdivide","duplicate","exportGLB","generate","color","keyframe","primitive","mesh","move","rotate","scale","rename","vertices","log"]) {
          lumen[op] = (...args) => {
            const caller = new Error().stack.split("\\n")[1] || "";
            const line = Number(/eval.js:(\\d+)/.exec(caller)?.[1]);
            return queue.push([[op,...args],line]);
          };
        }
        lumen.curve = spec => spec;
        const console = {log:lumen.log};
        (() => {\n`;
  const offset = prefix.split("\n").length - 1;
  let result;
  try {
    result = module.evalCode(
      prefix +
        `${data.code}\n})();
        JSON.stringify(queue)
      `,
      {
        memoryLimitBytes: Math.max(8, Math.min(64, data.memory ?? 32)) * 1048576,
        maxStackSizeBytes: 524288,
        shouldInterrupt: () => performance.now() > end,
      },
    );
  } catch (error) {
    const e = error as { message?: string; stack?: string };
    const line = Number(/eval\.js:(\d+)/.exec(e?.stack ?? "")?.[1]) - offset;
    const message = e?.message ?? String(error);
    throw Error(
      (line > 0 ? "Line " + line + " · " : "") +
        (message.includes("interrupted") ? "Script interrupted (time limit)" : message),
    );
  }
  if (typeof result !== "string" || result.length > 4000000) throw Error("Invalid or oversized script result.");
  return JSON.parse(result).map(([command, line]: [unknown[], number]) => {
    if (!Array.isArray(command)) throw Error("Invalid script command.");
    if (line > offset) Object.defineProperty(command, "sourceLine", { value: line - offset });
    return command;
  }) as unknown;
}
