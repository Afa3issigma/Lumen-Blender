import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { createRequire } from "node:module";
import { parseProject } from "../src/modeler/io";
import { defaultDoc } from "../src/modeler/store";
import { applyCommands, scriptObjects } from "../src/modeler/automate";
import { execute } from "../src/modeler/sandbox";
import { inspectExport } from "../src/modeler/exportAudit";
import { evaluateMesh } from "../src/modeler/evaluate";
import { encode } from "./headless";
import type { Job } from "./automate";

const validator = createRequire(import.meta.url)("gltf-validator");
async function inspectBuffer(bytes: Buffer, ext: string) {
  const report = await validator.validateBytes(new Uint8Array(bytes), { format: ext.slice(1), maxIssues: 100 });
  const messages = report.issues.messages as { severity: number; message: string; pointer: string }[];
  const describe = (m: (typeof messages)[number]) => [m.pointer, m.message].filter(Boolean).join(" ");
  if (report.issues.numErrors)
    throw Error(
      "glTF validation failed: " +
        messages
          .filter((m) => m.severity === 0)
          .map(describe)
          .join(", "),
    );
  const json = JSON.parse(
    ext === ".glb" ? bytes.subarray(20, 20 + bytes.readUInt32LE(12)).toString() : bytes.toString(),
  );
  return {
    objects: json.nodes?.length ?? 0,
    vertices: report.info.totalVertexCount ?? 0,
    triangles: report.info.totalTriangleCount ?? 0,
    materials: report.info.materialCount ?? 0,
    animations: report.info.animationCount ?? 0,
    warnings: messages.filter((m) => m.severity === 1).map(describe),
  };
}
async function run(job: Job) {
  const ext = extname(job.input ?? "").toLowerCase();
  if (job.input && !job.script && [".glb", ".gltf"].includes(ext))
    return inspectBuffer(await readFile(job.input), ext);
  if (job.input && ext !== ".lumen") throw Error("Load .lumen projects or inspect a .glb, .gltf or .lumen file.");
  let doc = job.input ? parseProject(await readFile(job.input, "utf8")) : defaultDoc();
  let log: string[] = [];
  const warnings: string[] = [];
  if (job.script) {
    const code = await readFile(job.script, "utf8");
    const commands = await execute({
      code,
      objects: scriptObjects(doc),
      folders: doc.folders,
      timeout: job.timeout,
      memory: job.memory,
    });
    const result = applyCommands(doc, commands);
    doc = result.doc;
    log = result.log;
    if (result.download)
      warnings.push("exportGLB() is an editor download request. Only the CLI output path is written.");
  }
  let vertices = 0,
    triangles = 0;
  for (const o of doc.objects)
    if (o.geometryId) {
      const m = evaluateMesh(o, doc);
      vertices += m.pos.length / 3;
      for (const f of m.faces) triangles += f.length - 2;
    }
  let exported;
  if (job.output && job.temp) {
    const type = extname(job.output).toLowerCase();
    if (type !== ".lumen") warnings.push(...inspectExport(doc).issues);
    if (type === ".obj") warnings.push("OBJ exports static geometry without images, rigs or animation.");
    const data = await encode(doc, type);
    if (Buffer.isBuffer(data)) {
      exported = await inspectBuffer(data, type);
      warnings.push(...exported.warnings);
    }
    await writeFile(job.temp, data, { flag: "wx" });
  }
  return {
    objects: doc.objects.length,
    vertices,
    triangles,
    materials: doc.materials.length,
    warnings,
    log,
    exported,
  };
}
process.once("message", async (job: Job) => {
  try {
    process.send!({ ok: true, ...(await run(job)) });
  } catch (e) {
    process.send!({ ok: false, error: e instanceof Error ? e.message : String(e) });
  } finally {
    process.disconnect();
  }
});
