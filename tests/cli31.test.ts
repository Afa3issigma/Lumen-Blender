import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync, spawn } from "node:child_process";
import { join } from "node:path";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";

const cli = ["--import", "tsx", "scripts/automate.ts"];
function run(status: number, ...args: string[]) {
  const result = spawnSync(process.execPath, [...cli, ...args], { encoding: "utf8", timeout: 90000 });
  assert.equal(result.status, status, result.stdout + result.stderr);
  return result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
test("CLI: existing projects, partial batch failure, protected outputs, timeout and cancellation", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lumen-cli-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = (name: string) => join(dir, name);
  const source = path("scene.lumen"),
    edit = path("edit.js"),
    bad = path("bad.lumen");
  const [fresh] = run(0, "run", "examples/surfaces.js", "--output", source);
  assert.equal(fresh.triangles, 1368);
  const bytes = readFileSync(source);
  writeFileSync(edit, 'lumen.rename("@Ripple","Revised");');
  writeFileSync(bad, "{}");
  const batch = run(1, edit, path("results"), bad, source);
  assert.equal(batch[0].job, 1);
  assert.equal(batch[0].ok, false);
  assert.equal(batch[1].ok, true);
  assert.match(readFileSync(batch[1].output, "utf8"), /Revised/);
  assert.match(run(1, "run", edit, "--project", source, "--output", source)[0].error, /exists/);
  writeFileSync(edit, 'lumen.delete("@Ripple");while(true){}');
  assert.match(
    run(1, "run", edit, "--project", source, "--output", path("lost.lumen"), "--timeout", "100")[0].error,
    /time limit/,
  );
  const child = spawn(process.execPath, [
    ...cli,
    "run",
    edit,
    "--timeout",
    "5000",
    "--output",
    path("cancelled.glb"),
  ]);
  const exit = once(child, "exit");
  for (let i = 0; i < 500 && !readdirSync(dir).some((n) => n.startsWith(".lumen-")); i++) await delay(20);
  child.kill("SIGINT");
  assert.equal((await exit)[0], 130);
  assert.deepEqual(readFileSync(source), bytes);
  assert.deepEqual(readdirSync(dir).sort(), ["bad.lumen", "edit.js", "results", "scene.lumen"]);
});
test("CLI: textured GLB and glTF export and independent inspection", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "lumen-export-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const ext of ["glb", "gltf"]) {
    const output = join(dir, "model." + ext);
    const [job] = run(0, "run", "examples/surfaces.js", "--output", output);
    assert.deepEqual(job.warnings, []);
    const [report] = run(0, "inspect", output, "--json");
    assert.equal(report.triangles, job.triangles);
    assert.equal(report.materials, 3);
    assert.equal(report.animations, 1);
  }
});
