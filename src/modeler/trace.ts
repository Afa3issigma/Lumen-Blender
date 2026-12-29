import { WebGPURenderer } from "three/webgpu";
import { WebGPUPathTracer } from "three-gpu-pathtracer/webgpu";
import type { Scene, Camera, ToneMapping } from "three";
import type { RenderOptions } from "./studioCore";
export async function trace(
  scene: Scene,
  cam: Camera,
  c: RenderOptions,
  tone: ToneMapping,
  ctx: CanvasRenderingContext2D,
  signal: AbortSignal,
  progress: (s: string) => void,
) {
  const renderer = new WebGPURenderer({ alpha: true });
  let tracer: WebGPUPathTracer | undefined;
  try {
    await renderer.init();
    if (!(renderer.backend as unknown as { isWebGPUBackend: boolean }).isWebGPUBackend)
      throw Error("No WebGPU adapter.");
    renderer.setSize(c.width, c.height);
    renderer.toneMapping = tone;
    renderer.toneMappingExposure = c.exposure;
    tracer = new WebGPUPathTracer(renderer);
    tracer.maxBounces = c.bounces;
    tracer.maxSamples = c.samples;
    tracer.minSamples = 1;
    tracer.renderDelay = 0;
    tracer.fadeDuration = 0;
    tracer.dynamicLowRes = false;
    await tracer.setScene(scene, cam);
    const start = performance.now();
    let last = start;
    while (!tracer.complete) {
      signal.throwIfAborted();
      await new Promise(requestAnimationFrame);
      tracer.renderSample();
      if (performance.now() - last > 1000) {
        const counts = await tracer.getSampleCountsAsync();
        progress("Tracing · " + counts.max + " / " + c.samples + " samples");
        last = performance.now();
        if (last - start > 300000) throw Error("Trace time limit reached.");
      }
    }
    tracer.renderTo();
    ctx.drawImage(renderer.domElement, 0, 0);
  } finally {
    tracer?.dispose();
    renderer.dispose();
  }
}
