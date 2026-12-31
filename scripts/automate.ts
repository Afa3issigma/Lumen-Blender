import { fork } from "node:child_process";
import { mkdir, link, mkdtemp, rm } from "node:fs/promises";
import { basename, dirname, extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export type Job = {
  script?: string;
  input?: string;
  output?: string;
  temp?: string;
  timeout: number;
  memory: number;
};
const usage =
  "npm run --silent automate -- run script.js [--project scene.lumen] --output model.glb [--timeout 1500] [--memory 32] | inspect file --json | script.js output-dir input.lumen ... [--obj]";
function jobs(args: string[]): Job[] {
  const list = [...args];
  function option(key: string) {
    const at = list.indexOf(key);
    if (at < 0) return;
    const value = list[at + 1];
    if (!value || value.startsWith("--")) throw Error("Missing value for " + key);
    list.splice(at, 2);
    return value;
  }
  const timeout = Number(option("--timeout") ?? 1500),
    memory = Number(option("--memory") ?? 32);
  if (
    !Number.isInteger(timeout) ||
    timeout < 100 ||
    timeout > 30000 ||
    !Number.isInteger(memory) ||
    memory < 8 ||
    memory > 64
  )
    throw Error("Use --timeout 100–30000 milliseconds and --memory 8–64 MiB.");
  const limits = { timeout, memory };
  const flag = (key: string) => list.includes(key) && !!list.splice(list.indexOf(key), 1);
  flag("--json");
  if (list[0] === "inspect" && list.length === 2) return [{ ...limits, input: list[1] }];
  if (list[0] === "run") {
    const input = option("--project"),
      output = option("--output");
    if (list.length !== 2 || !output) throw Error(usage);
    return [{ ...limits, script: list[1], input, output: resolve(output) }];
  }
  const obj = flag("--obj");
  const [script, dir, ...inputs] = list;
  if (!inputs.length || list.some((v) => v.startsWith("--")) || script === "inspect") throw Error(usage);
  return inputs.map((input) => ({
    ...limits,
    script,
    input,
    output: resolve(dir, basename(input, extname(input)) + (obj ? ".obj" : ".lumen")),
  }));
}

let cancelled = false;
let cancel = () => {};
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () => {
    cancelled = true;
    cancel();
  });
async function perform(job: Job) {
  let dir: string | undefined;
  try {
    if (job.output) {
      await mkdir(dirname(job.output), { recursive: true });
      dir = await mkdtemp(join(dirname(job.output), ".lumen-"));
      job.temp = join(dir, "result");
    }
    if (cancelled) throw Error("Cancelled");
    const result = await new Promise<{ ok: boolean; error?: string }>((ok, fail) => {
      const worker = fork(fileURLToPath(new URL("./job.ts", import.meta.url)), [], {
        execArgv: ["--import", "tsx", "--max-old-space-size=768"],
        stdio: ["ignore", "ignore", "inherit", "ipc"],
      });
      cancel = () => worker.kill("SIGKILL");
      const seconds = job.output?.toLowerCase().endsWith(".zip") ? 300 : 60;
      const timer = setTimeout(cancel, seconds * 1000);
      let response: { ok: boolean; error?: string } | undefined;
      worker.on("message", (data) => {
        response = data as typeof response;
      });
      worker.on("error", fail);
      worker.on("exit", (code) => {
        clearTimeout(timer);
        cancel = () => {};
        if (cancelled) fail(Error("Cancelled"));
        else if (!response || code !== 0)
          fail(Error("Job stopped. Check the " + seconds + " second deadline and available memory."));
        else ok(response);
      });
      worker.send(job);
    });
    if (!result.ok) throw Error(result.error);
    if (cancelled) throw Error("Cancelled");
    if (job.temp && job.output) await link(job.temp, job.output);
    return result;
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true });
  }
}
try {
  for (const [i, job] of jobs(process.argv.slice(2)).entries()) {
    const info = { job: i + 1, script: job.script, input: job.input, output: job.output };
    try {
      console.log(JSON.stringify({ ...info, ...(await perform(job)) }));
    } catch (e) {
      console.log(
        JSON.stringify({
          ...info,
          ok: false,
          error: (e as NodeJS.ErrnoException).code === "EEXIST" ? "Output exists. Choose a new path." : String(e),
        }),
      );
      process.exitCode = cancelled ? 130 : 1;
    }
    if (cancelled) break;
  }
} catch (e) {
  console.log(JSON.stringify({ ok: false, error: String(e) }));
  process.exitCode = 1;
}
