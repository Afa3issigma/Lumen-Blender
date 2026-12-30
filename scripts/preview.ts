import { build } from "esbuild";
import { chromium } from "playwright-core";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { Doc } from "../src/modeler/types";
import type { Views } from "../src/modeler/previews";

export async function preview(doc: Doc, opts: Views) {
  const executablePath =
    process.env.LUMEN_CHROMIUM ??
    ["/usr/bin/chromium", "/usr/bin/google-chrome", chromium.executablePath()].find((p) => existsSync(p));
  if (!executablePath || !existsSync(executablePath))
    throw Error("Preview backend unavailable. Set LUMEN_CHROMIUM to a Chromium executable with WebGL 2.");
  const bundle = await build({
    entryPoints: [fileURLToPath(new URL("../src/modeler/previews.ts", import.meta.url))],
    bundle: true,
    format: "iife",
    globalName: "previewAPI",
    write: false,
    minify: true,
    platform: "browser",
  });
  const browser = await chromium
    .launch({ executablePath, headless: true, args: ["--enable-unsafe-swiftshader"] })
    .catch((e) => {
      throw Error("Chromium preview backend failed to start: " + e.message);
    });
  try {
    const page = await browser.newPage({ serviceWorkers: "block" });
    await page.route("**/*", (r) => r.abort());
    if (!(await page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"))))
      throw Error("Preview backend unavailable: WebGL 2 required. Enable WebGL or use SwiftShader.");
    await page.addScriptTag({ content: bundle.outputFiles[0].text });
    const chunks: Buffer[] = [];
    await page.exposeFunction("sendPreview", (chunk: string) => {
      chunks.push(Buffer.from(chunk, "base64"));
    });
    await page.evaluate(
      async ({ doc, opts }) => {
        const api = globalThis as unknown as {
          previewAPI: typeof import("../src/modeler/previews");
          sendPreview: (s: string) => Promise<void>;
        };
        const data = await api.previewAPI.renderViews(doc, opts, new AbortController().signal, () => {});
        for (let i = 0; i < data.length; i += 32768)
          await api.sendPreview(btoa(String.fromCharCode(...data.subarray(i, i + 32768))));
      },
      { doc, opts },
    );
    return Buffer.concat(chunks);
  } finally {
    await browser.close();
  }
}
