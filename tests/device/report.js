// Runs inside each test app and tells the page around it what happened.
{
  const query = new URLSearchParams(location.search);
  const name = query.get("case");
  parent.postMessage({ began: name }, "*");

  // Without this, WebGL drawn on the page can't be read back later.
  const getContext = HTMLCanvasElement.prototype.getContext;
  HTMLCanvasElement.prototype.getContext = function (type, options) {
    const keep = type === "webgl2" ? { ...options, preserveDrawingBuffer: true } : options;
    return getContext.call(this, type, keep);
  };

  const waitFor = async (check, time) => {
    const end = performance.now() + time;
    while (!check() && performance.now() < end) {
      await new Promise((resolve) => setTimeout(resolve, 50));
    }
  };

  const canvases = () => document.querySelectorAll("#snow canvas");

  /** Whether any flake is in the part of the canvas that shows. */
  const hasSnow = () => {
    const [canvas] = canvases();
    if (!canvas) return false;
    const copy = document.createElement("canvas");
    copy.width = 200;
    copy.height = 100;
    const context = copy.getContext("2d");
    context.drawImage(canvas, 0, 0);
    return context.getImageData(0, 0, 200, 100).data.some((value) => value > 100);
  };

  addEventListener("load", async () => {
    const mode = () => document.querySelector("#snow")?.dataset.mode;
    await waitFor(mode, 12_000);
    const drawn = mode() === "worker" || mode() === "page";
    if (drawn) await waitFor(hasSnow, 5000);
    const result = {
      done: name,
      mode: mode() ?? "timed out",
      snow: hasSnow(),
      ok: drawn ? canvases().length === 1 && hasSnow() : canvases().length === 0,
    };
    if (query.has("destroy")) {
      window.snow.destroy();
      result.ok &&= canvases().length === 0;
    }
    parent.postMessage(result, "*");
  });
}
