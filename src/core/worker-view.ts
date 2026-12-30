import { version } from "../../package.json" with { type: "json" };
import { observeInView } from "./observe-in-view.ts";
import { observeSize } from "./observe-size.ts";
import type { ResolvedSettings } from "./settings.ts";
import type { View } from "./view.ts";
import type { WorkerMessage, WorkerReply } from "./worker.ts";

/** The worker runs but has no WebGL2, so starting it another way won't help. */
export class CannotDraw extends Error {}

/** Seconds a worker may take to load and answer before something else is tried. */
const MAX_SILENCE = 10;

/**
 * A canvas and the size it was made to cover, in CSS px. Working that out from the
 * canvas instead can round to just under, and it would be replaced forever.
 */
interface Cover {
  canvas: HTMLCanvasElement;
  width: number;
  height: number;
  dpr: number;
}

/**
 * Snow drawn from a worker with its own loop, so a busy page can't make it
 * stutter.
 *
 * The browser shows a worker's frames without waiting for the page, so for a
 * moment after a resize it stretches a frame of one size over a canvas of
 * another. To rule that out a canvas never changes size here. It covers the
 * whole screen and the layer crops it, so most resizes don't involve the snow at
 * all. When that isn't enough, or the pixel ratio changes, a new canvas takes
 * over once it's on the screen.
 */
export function createWorkerView(
  layer: HTMLElement,
  worker: Worker,
  settings: ResolvedSettings,
): View {
  const post = (message: WorkerMessage, transfer: Transferable[] = []) =>
    worker.postMessage(message, transfer);
  const { screen } = window;
  post({
    type: "start",
    settings,
    screen: { width: screen.width, height: screen.height },
  });

  /** The canvas on the screen. */
  let shown: Cover | undefined;
  /**
   * The canvas that takes over once it's on the screen too. Only ever one, so
   * quick changes don't pile up: the next canvas skips to the latest.
   */
  let next: Cover | undefined;
  /** The layer, from `observeSize`, which reports it right away. */
  let view: { width: number; height: number; dpr: number };

  let fail: (error: Error) => void;
  const ready = new Promise<void>((resolve, reject) => {
    fail = reject;
    worker.onmessage = ({ data }: MessageEvent<WorkerReply>) => {
      if (data.type === "started") {
        clearInterval(silence);
        if (data.version !== version) {
          console.warn("snowfield: the worker file is from another version. Copy worker.js again.");
          reject(new Error("The worker is from another version"));
        }
      } else if (data.type === "drawn") resolve();
      else if (data.type === "shown") replace();
      else if (data.type === "error") dropNext(data.message);
    };
    worker.onerror = () => reject(new Error("The worker did not load"));
  });

  // Any script can load and do nothing, such as the wrong file. This counts
  // turns instead of time, as a busy page may be late to hear the answer.
  let turns = 0;
  const silence = setInterval(() => {
    if (++turns === MAX_SILENCE) fail(new Error("The worker did not answer"));
  }, 1000);

  /** Make sure a canvas covers the view at the right pixel ratio. */
  const cover = () => {
    const dpr = Math.min(view.dpr, settings.maxPixelRatio);
    // Without a size there is nothing to draw yet.
    if (!dpr || next) return;
    if (dpr === shown?.dpr && view.width <= shown.width && view.height <= shown.height) return;
    const canvas = document.createElement("canvas");
    const width = Math.max(view.width, screen.width);
    const height = Math.max(view.height, screen.height);
    canvas.width = Math.ceil(width * dpr);
    canvas.height = Math.ceil(height * dpr);
    canvas.style.cssText = `position:absolute;left:0;top:0;max-width:none;width:${canvas.width / dpr}px;height:${canvas.height / dpr}px`;
    next = { canvas, width, height, dpr };
    try {
      const offscreen = canvas.transferControlToOffscreen();
      post({ type: "canvas", canvas: offscreen, width, height, dpr }, [offscreen]);
      layer.append(canvas);
    } catch (error) {
      dropNext(String(error));
    }
  };

  const replace = () => {
    if (shown) {
      shown.canvas.remove();
      post({ type: "retire" });
    }
    shown = next;
    next = undefined;
    cover();
  };

  /** Keep the canvas on the screen, if any. The next change tries again. */
  const dropNext = (message: string) => {
    next?.canvas.remove();
    next = undefined;
    if (!shown) fail(new CannotDraw(message));
  };

  // Not every browser pauses a worker's animation frames in a hidden tab.
  let inView = true;
  const pause = () => post({ type: "pause", paused: document.hidden || !inView || !view.dpr });
  const unobserveSize = observeSize(layer, (width, height, dpr) => {
    view = { width, height, dpr };
    cover();
    pause();
  });
  document.addEventListener("visibilitychange", pause);
  const unobserveInView = observeInView(layer, (now) => {
    inView = now;
    pause();
  });

  return {
    ready,
    update(latest) {
      settings = latest;
      post({ type: "settings", settings });
      cover();
    },
    destroy() {
      clearInterval(silence);
      unobserveInView();
      unobserveSize();
      document.removeEventListener("visibilitychange", pause);
      // Let it free WebGL first. Otherwise the next snow can be delayed on Firefox.
      post({ type: "destroy" });
      setTimeout(() => worker.terminate(), 1000);
      shown?.canvas.remove();
      next?.canvas.remove();
      fail(new Error("Destroyed"));
    },
  };
}
