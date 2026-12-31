import { readFileSync } from "node:fs";
import { build, type Plugin } from "rolldown";
import { transformSync } from "rolldown/utils";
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

/** Svelte components ship as source, which each app's Svelte then compiles. */
const copySvelte: Plugin = {
  name: "copy-svelte",
  resolveId(id) {
    return id.endsWith(".svelte") ? { id, external: true } : null;
  },
  generateBundle() {
    const source = readFileSync("src/Snow.svelte", "utf8").replaceAll('.ts"', '.js"');
    this.emitFile({ type: "asset", fileName: "Snow.svelte", source });
  },
};

/** React's JSX is the same everywhere, so unlike Solid's it's compiled here. */
const compileReact: Plugin = {
  name: "compile-react",
  transform: {
    filter: { id: /\/react\.tsx$/ },
    handler(code, id) {
      const jsx = { runtime: "automatic", importSource: "react" } as const;
      return { code: transformSync(id, code, { jsx, tsconfig: false }).code, moduleType: "js" };
    },
  },
};

/** Adapters import the built core, so it isn't split into files they can share. */
const importCore: Plugin = {
  name: "import-core",
  resolveId(id) {
    return id === "./core/index.ts" ? { id: "./index.js", external: true } : null;
  },
};

export default defineConfig({
  entry: {
    index: "src/core/index.ts",
    react: "src/react.tsx",
    vue: "src/vue.ts",
    svelte: "src/svelte.ts",
    solid: "src/solid.tsx",
    solid1: "src/solid1.tsx",
    // Not public. The Svelte component imports it.
    adapter: "src/adapter.ts",
  },
  platform: "browser",
  target,
  tsconfig: "src/tsconfig.json",
  hash: false,
  // Solid components ship as JSX. Each app compiles them for a server, the
  // browser or both. Compiled here, they would only fit one of those.
  outputOptions: {
    entryFileNames: ({ name }) => `${name}.${/^solid1?$/.test(name) ? "jsx" : "js"}`,
  },
  plugins: [minifyShaders, bundleWorker, copySvelte, compileReact, importCore],
});
