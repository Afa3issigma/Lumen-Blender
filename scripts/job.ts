import { ancestors } from "../src/modeler/hierarchy";
import { readFile, writeFile } from "node:fs/promises";
import { extname } from "node:path";
import { createRequire } from "node:module";
import { parseProject } from "../src/modeler/io";
import { defaultDoc } from "../src/modeler/store";
import { runCommands, scriptObjects } from "../src/modeler/automate";
import { execute } from "../src/modeler/sandbox";
import { inspectExport } from "../src/modeler/exportAudit";
import { evaluateMesh } from "../src/modeler/evaluate";
import { encode } from "./headless";
import type { Job } from "./automate";

const validator = createRequire(import.meta.url)("gltf-validator");
async function inspectBuffer(bytes: Buffer, ext: string) {
  const report = await validator.validateBytes(new Uint8Array(bytes), { format: ext.slice(1), maxIssues: 5000 });
  if (!report.info && !report.issues.numErrors) throw Error("Validation report incomplete. Reduce primitive count or unused attributes.");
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
  let previews;
  const warnings: string[] = [];
  if (job.script) {
    const code = await readFile(job.script, "utf8");
    const commands = await execute({
      code,
      objects: scriptObjects(doc),
      materials:doc.materials,
      folders: doc.folders,
      timeout: job.timeout,
      memory: job.memory,
    });
    const result = await runCommands(doc, commands);
    warnings.push(...result.warnings);
    doc = result.doc;
    log = result.log;
    previews = result.previews;
    if (result.download)
      warnings.push("exportGLB() is an editor download request. Only the CLI output path is written.");
  }
  const byId = new Map(doc.objects.map((o) => [o.id, o]));
  let visibleTriangles = 0;
  let vertices = 0,
    triangles = 0;
  for (const o of doc.objects)
    if (o.geometryId) {
      const m = evaluateMesh(o, doc);
      vertices += m.pos.length / 3;
      const count = m.faces.reduce((n, f) => n + f.length - 2, 0);
      triangles += count;
      if (o.visible && !ancestors(o, byId).some((p) => !p.visible)) visibleTriangles += count;
    }
  let exported;
  if (job.output && job.temp) {
    const type = extname(job.output).toLowerCase();
    if (type === ".zip" && !previews) throw Error("Add lumen.renderViews({...}) for a preview ZIP.");
    if (type !== ".zip" && previews) warnings.push("Use --output previews.zip to render the queued views.");
    if (type !== ".lumen" && type !== ".zip") warnings.push(...inspectExport(doc).issues);
    if (type === ".obj") warnings.push("OBJ exports static geometry without images, rigs or animation.");
    const data =
      type === ".zip" && previews
        ? await (await import("./preview")).preview(doc, previews)
        : await encode(doc, type);
    if (type !== ".zip" && Buffer.isBuffer(data)) {
      exported = await inspectBuffer(data, type);
      warnings.push(...exported.warnings);
    }
    await writeFile(job.temp, data, { flag: "wx" });
  }
  return {
    objects: doc.objects.length,
    visibleTriangles,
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
