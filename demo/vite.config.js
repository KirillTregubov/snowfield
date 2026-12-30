import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const path = (file) => fileURLToPath(new URL(file, import.meta.url));

// Reports the frames of the worker that draws the snow, only in this demo.
let reportsFrames = false;
const reportWorkerFrames = () => ({
  name: "report-worker-frames",
  transform(code, id) {
    if (id.split("?")[0] !== path("../src/core/worker.ts")) return;
    reportsFrames = true;
    return `${readFileSync(path("src/report-worker-frames.js"), "utf8")}\n${code}`;
  },
  generateBundle() {
    if (!reportsFrames) throw new Error("The snow's worker to measure is not in the build");
  },
});

// Fetches the font along with the CSS, so the text is less likely to jump.
const preloadFont = () => ({
  name: "preload-font",
  transformIndexHtml(_html, { bundle }) {
    // The dev server has no bundle.
    if (!bundle) return;
    const font = Object.keys(bundle).find((file) =>
      /familjen-grotesk-latin-wght-normal-[^/]*\.woff2$/.test(file),
    );
    if (!font) throw new Error("The font to preload is not in the build");
    return [
      {
        tag: "link",
        attrs: {
          rel: "preload",
          as: "font",
          type: "font/woff2",
          href: `/${font}`,
          crossorigin: true,
        },
        injectTo: "head-prepend",
      },
    ];
  },
});

export default defineConfig({
  // Uses the library's source, so edits show at once.
  resolve: { alias: { snowfield: path("../src/core/index.ts") } },
  plugins: [reportWorkerFrames(), preloadFont()],
  worker: { format: "es", plugins: () => [reportWorkerFrames()] },
});
