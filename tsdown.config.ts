import { build, type Plugin } from "rolldown";
import { defineConfig } from "tsdown";

const target = "es2022";

/** Minifiers leave text alone, so comments in the shaders would be downloaded. */
const minifyShaders: Plugin = {
  name: "minify-shaders",
  transform(code, id) {
    if (!id.endsWith("/renderer.ts")) return;
    // The version must stay on a line of its own.
    return code.replace(
      /(`#version 300 es\n)([^`]+)/g,
      (_, version: string, body: string) =>
        version +
        body
          .replace(/\/\/.*/g, "")
          .replace(/\s+/g, " ")
          // Only between two words, or two signs, as `- -` isn't `--`.
          .replace(/ (?<!\w (?=\w))(?<![+-] (?=[+-]))/g, ""),
    );
  },
};

/** Builds the worker into one file that imports nothing, and into text. */
const bundleWorker: Plugin = {
  name: "bundle-worker",
  async load(id) {
    if (!id.endsWith("/worker-text.ts")) return;
    const { output } = await build({
      input: "src/core/worker.ts",
      write: false,
      plugins: [minifyShaders],
      transform: { target },
      output: { minify: true },
    });
    const { code } = output[0];
    this.emitFile({ type: "asset", fileName: "worker.js", source: code });
    return `export default ${JSON.stringify(code)}`;
  },
};

export default defineConfig({
  entry: "src/core/index.ts",
  platform: "browser",
  target,
  tsconfig: "src/tsconfig.json",
  hash: false,
  plugins: [minifyShaders, bundleWorker],
});
