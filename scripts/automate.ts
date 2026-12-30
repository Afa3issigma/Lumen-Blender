import { readFile, writeFile, mkdir } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { OBJExporter } from "three/examples/jsm/exporters/OBJExporter.js";
import { parseProject, serializeDoc, buildExportRoot } from "../src/modeler/io";
import { applyCommands } from "../src/modeler/automate";
import { execute } from "../src/modeler/sandbox";

const [script, destination, ...args] = process.argv.slice(2);
const inputs = args.filter((a) => a !== "--obj");
if (!script || !destination || !inputs.length) {
  console.error("Usage: npm run automate -- macro.js output-dir input.lumen [more.lumen ...] [--obj]");
  process.exit(1);
}
const code = await readFile(script, "utf8");
await mkdir(destination, { recursive: true });
for (const input of inputs) {
  try {
    const source = parseProject(await readFile(input, "utf8"));
    const objects = source.objects.map(({ id, name, position, kind, geometryId, rotation, scale, folderId, visible, locked }) => ({
        folderId: folderId ?? null, visible, locked,
      rotation,
      scale,
      faces: geometryId ? source.geometries[geometryId].mesh.faces : undefined,
      id,
      name,
      position,
      kind,
      selected: false,
      vertices: geometryId ? source.geometries[geometryId].mesh.pos : undefined,
    }));
    const commands = await execute({ objects, folders:source.folders, code });
    const { doc, log } = applyCommands(source, commands);
    const target = join(destination, basename(input, extname(input)));
    const obj = args.includes("--obj");
    const output = obj ? new OBJExporter().parse(buildExportRoot(doc)) : serializeDoc(doc);
    await writeFile(target + (obj ? ".obj" : ".lumen"), output, { flag: "wx" });
    console.log(input, ...log);
  } catch (e) {
    console.error(input, e instanceof Error ? e.message : e);
    process.exitCode = 1;
  }
}
