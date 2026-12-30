import { version } from "../../package.json" with { type: "json" };
import { SnowModel } from "./model.ts";
import { createRenderer, type Renderer } from "./renderer.ts";
import type { ResolvedSettings, ScreenSize } from "./settings.ts";

interface StartMessage {
  type: "start";
  settings: ResolvedSettings;
  screen: ScreenSize;
}

/** Draw to this canvas from now on. The size is in CSS px. */
interface CanvasMessage {
  type: "canvas";
  canvas: OffscreenCanvas;
  width: number;
  height: number;
  dpr: number;
}

export type WorkerMessage =
  | StartMessage
  | CanvasMessage
  /** Free every canvas but the newest. */
  | { type: "retire" }
  | { type: "settings"; settings: ResolvedSettings }
  | { type: "pause"; paused: boolean }
  /** Free every canvas and stop. */
  | { type: "destroy" };

export type WorkerReply =
  /** The worker runs. It draws once it gets a canvas. */
  | { type: "started"; version: string }
  /** The newest canvas has been drawn to. */
  | { type: "drawn" }
  /** The newest canvas has reached the screen. */
  | { type: "shown" }
  /** The newest canvas can't be used. Any older one still is. */
  | { type: "error"; message: string };

const reply = (message: WorkerReply) => postMessage(message);

let model: SnowModel;
/** One per canvas. All are drawn, so they match while one replaces another. */
let renderers: Renderer[] = [];
let last = 0;
let frame = 0;
let paused = false;

const loop = (now: number) => {
  frame = requestAnimationFrame(loop);
  model.advance(last ? (now - last) / 1000 : 0);
  last = now;
  for (const renderer of renderers) renderer.draw(model);
};

const run = () => {
  cancelAnimationFrame(frame);
  if (!paused && renderers.length) frame = requestAnimationFrame(loop);
};

function useCanvas({ canvas, width, height, dpr }: CanvasMessage) {
  let renderer: Renderer | undefined;
  try {
    renderer = createRenderer(canvas);
    // The context can already be lost, such as when memory is short. Any older
    // canvas still works, so leave it and the model alone.
    if (!renderer.isReady()) throw new Error("The WebGL context is lost");
    model.resize(width, height);
    renderer.resize(canvas.width, canvas.height, dpr);
    renderer.draw(model);
  } catch (error) {
    renderer?.destroy();
    reply({ type: "error", message: String(error) });
    return;
  }
  renderers.push(renderer);
  run();
  reply({ type: "drawn" });
  // Drawing isn't showing, which can take a few hundred ms more. A worker only
  // gets its second frame once the browser has taken the first.
  requestAnimationFrame(() => requestAnimationFrame(() => reply({ type: "shown" })));
}

addEventListener("message", ({ data }: MessageEvent<WorkerMessage>) => {
  if (data.type === "start") {
    model = new SnowModel(data.settings, data.screen);
    reply({ type: "started", version });
  } else if (data.type === "canvas") {
    useCanvas(data);
  } else if (data.type === "retire") {
    for (const renderer of renderers.splice(0, renderers.length - 1)) renderer.destroy();
  } else if (data.type === "settings") {
    // The loop draws them, so many changes in a row cost one frame.
    model.update(data.settings);
  } else if (data.type === "destroy") {
    for (const renderer of renderers) renderer.destroy();
    close();
  } else if (paused !== data.paused) {
    // Sent on every resize too, which shouldn't disturb the frame that's due.
    paused = data.paused;
    run();
  }
});
