import { SnowModel } from "./model.ts";
import { observeInView } from "./observe-in-view.ts";
import { observeSize } from "./observe-size.ts";
import { createRenderer } from "./renderer.ts";
import type { ResolvedSettings } from "./settings.ts";
import type { View } from "./view.ts";

/**
 * The first time a device sees the shaders, compiling them can take a quarter of
 * a second. Only this extension can tell when they're done without holding up the
 * page until then. It has to be asked for again after a lost context comes back.
 */
function isCompiled(gl: WebGL2RenderingContext, program: WebGLProgram): boolean {
  const extension = gl.getExtension("KHR_parallel_shader_compile");
  return !extension || gl.getProgramParameter(program, extension.COMPLETION_STATUS_KHR);
}

/** Snow drawn by the page itself. Throws without WebGL2. */
export function createPageView(layer: HTMLElement, settings: ResolvedSettings): View {
  const model = new SnowModel(settings, window.screen);
  const canvas = document.createElement("canvas");
  canvas.style.cssText = "display:block;width:100%;height:100%";
  const renderer = createRenderer(canvas, isCompiled);
  layer.append(canvas);

  let frame = 0;
  let last = 0;
  let ratio = 0;
  let inView = true;
  let destroyed = false;

  const fit = () => {
    const dpr = Math.min(ratio, model.settings.maxPixelRatio);
    renderer.resize(Math.round(model.width * dpr), Math.round(model.height * dpr), dpr);
    // Resizing clears a canvas. Draw at once so it never shows empty.
    renderer.draw(model);
  };
  // Browsers pause this in hidden tabs. `advance` ignores the gap.
  const loop = (now: number) => {
    model.advance(last ? (now - last) / 1000 : 0);
    last = now;
    renderer.draw(model);
    // Last, so that if drawing throws it isn't tried again on every frame.
    frame = requestAnimationFrame(loop);
  };
  const run = () => {
    cancelAnimationFrame(frame);
    // Firefox can still report a change after its observer is disconnected.
    if (inView && ratio && !destroyed) frame = requestAnimationFrame(loop);
  };
  const unobserveSize = observeSize(layer, (width, height, dpr) => {
    ratio = dpr;
    if (dpr) {
      model.resize(width, height);
      fit();
    }
    // Last, as `fit` throws if it can't draw, and then nothing should run.
    run();
  });
  const unobserveInView = observeInView(layer, (now) => {
    inView = now;
    run();
  });

  // Not in `loop`, which stops while the snow is out of view.
  const start = async () => {
    while (!destroyed && !renderer.isReady()) {
      await new Promise((resolve) => setTimeout(resolve, 16));
    }
  };

  return {
    ready: start(),
    update(next) {
      const { maxPixelRatio } = model.settings;
      // The loop draws them, so many changes in a row cost one frame.
      model.update(next);
      if (ratio && next.maxPixelRatio !== maxPixelRatio) fit();
    },
    destroy() {
      destroyed = true;
      cancelAnimationFrame(frame);
      unobserveInView();
      unobserveSize();
      renderer.destroy();
      canvas.remove();
    },
  };
}
