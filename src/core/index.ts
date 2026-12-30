import { resolveSettings, sameSettings, type SnowSettings } from "./settings.ts";
import type { View } from "./view.ts";
import { CannotDraw, createWorkerView } from "./worker-view.ts";

export { defaultDensity, type ScreenSize, type SnowSettings } from "./settings.ts";

export interface SnowOptions extends SnowSettings {
  /**
   * Draw in a worker where the browser can, so a busy page can't make the snow
   * stutter. Defaults to true, except in Safari, where a worker stutters.
   */
  worker?: boolean | undefined;
  /**
   * Where you host `snowfield/worker.js`, for sites where the automatic way is
   * blocked. It must be on the same origin as the page.
   */
  workerUrl?: string | URL | undefined;
}

/** What is drawing the snow. */
export type SnowMode = "worker" | "page" | "none";

/** The snow that `createSnow` starts, to change, hide or stop it. */
export interface Snowfield {
  /**
   * Settles once the snow has started, or can't. Never rejects. In a worker, the
   * snow only starts once the element has a size.
   */
  ready: Promise<SnowMode>;
  /** Changes the settings passed and keeps the rest. `undefined` resets one. */
  update(settings: SnowSettings): void;
  /** What is drawing the snow now. "none" while it loads, and when there's no snow. */
  readonly mode: SnowMode;
  /** Whether it was last hidden, by `hide` or the `hidden` setting, and not shown. */
  readonly hidden: boolean;
  /**
   * Fades the snow out and pauses it. Resolves to true once it's gone, or false if
   * something stopped the fade, such as `show`. Never rejects.
   */
  hide(): Promise<boolean>;
  /**
   * Fades the snow back in after `hide`. There's still none for people who want
   * less motion, unless `respectReducedMotion` is false.
   */
  show(): void;
  destroy(): void;
}

/**
 * Safari runs a worker's animation frames from a timer that drifts from the
 * screen's refresh, so some refreshes get no new snow and others get two. The
 * page's frames do follow the screen. Every browser on an iPhone is the same.
 */
const isSafari = () => navigator.vendor.startsWith("Apple");

/** Ways to start the worker without a `workerUrl`, best first. */
const workerSources = [
  // Bundlers look for exactly this shape, so the URL must stay inline.
  () => new Worker(new URL("./worker.js", import.meta.url), { type: "module" }),
  // For files on another origin, such as a CDN, and tools that don't bundle
  // workers. Strict security rules can block this one, so it comes second.
  async () => {
    const { default: text } = await import("./worker-text.ts");
    const url = URL.createObjectURL(new Blob([text], { type: "text/javascript" }));
    try {
      return new Worker(url, { type: "module" });
    } finally {
      URL.revokeObjectURL(url);
    }
  },
];

/** Covers the host without taking part in its layout or clicks. */
function addLayer(host: HTMLElement) {
  const layer = document.createElement("div");
  // The body can be much taller than the window. The snow belongs to the window,
  // on top of everything, such as a header with a `z-index` of its own.
  const place = host === document.body ? "fixed;z-index:2147483647" : "absolute";
  layer.style.cssText = `position:${place};inset:0;overflow:hidden;pointer-events:none`;
  layer.setAttribute("aria-hidden", "true");
  host.append(layer);
  return layer;
}

/**
 * Snow over `host`, which needs a `position` such as `relative`. Pass
 * `document.body` for snow over the whole window, on top of everything.
 */
export function createSnow(host: HTMLElement, options: SnowOptions = {}): Snowfield {
  const { worker = !isSafari(), workerUrl, ...initial } = options;
  let settings: SnowSettings = initial;
  let resolved = resolveSettings(settings, window.screen);
  let layer: HTMLElement | undefined;
  let view: View | undefined;
  let active = false;
  let destroyed = false;
  let { hidden = false } = initial;
  let mode: SnowMode = "none";
  /** The latest fade, in or out. */
  let fade: Animation | undefined;
  /** Goes up when the snow starts or stops, so a slow start can tell it's stale. */
  let run = 0;

  const stop = () => {
    run++;
    view?.destroy();
    layer?.remove();
    view = layer = fade = undefined;
    mode = "none";
  };

  /** Fade out and pause, or carry on and fade in. */
  const toggle = (target: HTMLElement) => {
    target.style.display = "";
    // From wherever an unfinished fade got to.
    const from = Number(getComputedStyle(target).opacity);
    fade?.cancel();
    fade = target.animate(
      { opacity: [from, active ? 1 : 0] },
      // Quick to leave, as someone asked for that. Gentle to come back.
      {
        duration: active ? 1500 : 800,
        easing: active ? "ease-in-out" : "ease-out",
        fill: "both",
      },
    );
    fade.onfinish = () => {
      // Out of view, so nothing is drawn.
      if (!active) target.style.display = "none";
    };
  };

  const start = async (useWorker = worker): Promise<SnowMode> => {
    if (!("WebGL2RenderingContext" in window)) return "none";
    const current = ++run;
    const parent = (layer = addLayer(host));
    if (useWorker && "transferControlToOffscreen" in HTMLCanvasElement.prototype) {
      const sources = workerUrl
        ? [() => new Worker(workerUrl, { type: "module" }), ...workerSources]
        : workerSources;
      for (const createWorker of sources) {
        let running: Worker | undefined;
        try {
          running = await createWorker();
          if (current !== run) {
            running.terminate();
            return "none";
          }
          view = createWorkerView(parent, running, resolved);
          await view.ready;
          // If the worker crashes later on, the page takes over.
          running.onerror = () => {
            if (current !== run) return;
            stop();
            if (active) void start(false);
          };
          return (mode = "worker");
        } catch (error) {
          running?.terminate();
          if (current !== run) return "none";
          view?.destroy();
          view = undefined;
          if (error instanceof CannotDraw) break;
        }
      }
    }
    try {
      const { createPageView } = await import("./page-view.ts");
      if (current !== run) return "none";
      view = createPageView(parent, resolved);
      await view.ready;
      return current === run ? (mode = "page") : "none";
    } catch {
      if (current === run) stop();
      return "none";
    }
  };

  const lessMotion = matchMedia("(prefers-reduced-motion: reduce)");

  /** Start or stop to match `hidden`, the settings and what the visitor prefers. */
  const sync = async (): Promise<SnowMode> => {
    const { respectReducedMotion = true } = settings;
    const wanted = !destroyed && !hidden && !(respectReducedMotion && lessMotion.matches);
    if (wanted === active) return "none";
    active = wanted;
    if (layer) toggle(layer);
    else if (wanted) return start();
    return "none";
  };
  lessMotion.addEventListener("change", sync);

  return {
    ready: sync(),
    update(changes) {
      if (destroyed) return;
      const { hidden: before = false } = settings;
      settings = { ...settings, ...changes };
      const { hidden: after = false } = settings;
      // Passing the same value again must not undo `hide` or `show`.
      if (after !== before) hidden = after;
      const next = resolveSettings(settings, window.screen);
      const same = sameSettings(resolved, next);
      resolved = next;
      sync();
      if (!same) view?.update(next);
    },
    get mode() {
      return active ? mode : "none";
    },
    get hidden() {
      return hidden;
    },
    async hide() {
      hidden = true;
      sync();
      try {
        await fade?.finished;
      } catch {
        return false;
      }
      return !active;
    },
    show() {
      hidden = false;
      sync();
    },
    destroy() {
      destroyed = true;
      active = false;
      lessMotion.removeEventListener("change", sync);
      stop();
    },
  };
}
