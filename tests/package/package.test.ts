// What npm would publish. Packing builds it first, through `prepack`.
import { execFile, execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import { publint } from "publint";
import { build, type Plugin } from "rolldown";
import { compile } from "svelte/compiler";
import { afterAll, beforeAll, expect, test } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const app = mkdtempSync(join(tmpdir(), "snowfield-package-"));
const installed = join(app, "node_modules/snowfield");
let tarball: Buffer;

const read = (file: string) => readFileSync(join(installed, file), "utf8");

const compileSvelte: Plugin = {
  name: "compile-svelte",
  transform(code, id) {
    if (!id.endsWith(".svelte")) return null;
    const { js, warnings } = compile(code, { filename: id });
    expect(warnings).toEqual([]);
    return js;
  },
};

/** Bundle an app that has the package installed. */
async function bundle(code: string) {
  const input = join(app, "main.js");
  writeFileSync(input, code);
  const { output } = await build({
    input,
    write: false,
    external: /^(react|vue|svelte|solid-js|@solidjs)(\/|$)/,
    plugins: [compileSvelte],
    // Each app compiles Solid's JSX.
    transform: { jsx: "preserve" },
    output: { minify: true },
  });
  return output.filter((file) => file.type === "chunk");
}

beforeAll(() => {
  execFileSync("npm", ["pack", "--silent", "--pack-destination", app], { cwd: root });
  const file = join(
    app,
    readdirSync(app).find((name) => name.endsWith(".tgz"))!,
  );
  tarball = readFileSync(file);
  mkdirSync(installed, { recursive: true });
  execFileSync("tar", ["-xzf", file, "-C", installed, "--strip-components=1"]);
}, 60_000);

afterAll(() => rmSync(app, { recursive: true, force: true }));

test("follows the rules for packages", async () => {
  const { buffer, byteOffset, byteLength } = tarball;
  const pack = { tarball: buffer.slice(byteOffset, byteOffset + byteLength) as ArrayBuffer };
  expect((await publint({ pack, strict: true })).messages).toEqual([]);
});

test("has only the build, the README and the licence", () => {
  expect(readdirSync(installed).toSorted()).toEqual([
    "LICENSE",
    "README.md",
    "dist",
    "package.json",
  ]);
  const files = readdirSync(join(installed, "dist"));
  expect(files).toEqual(expect.arrayContaining(["index.d.ts", "index.js", "worker.js"]));
});

test.for(["module", "commonjs"])("loads in Node as %s without a browser", (type) => {
  const load = type === "module" ? 'await import("snowfield")' : 'require("snowfield")';
  const code = `
    const { createSnow, defaultDensity } = ${load};
    console.log(typeof createSnow, typeof defaultDensity);
  `;
  const output = execFileSync("node", ["--input-type", type, "-e", code], { cwd: app });
  expect(output.toString().trim()).toBe("function function");
});

test("works in a strict TypeScript project", () => {
  writeFileSync(
    join(app, "main.mts"),
    `
    import { createSnow, defaultDensity } from "snowfield";
    const snow = createSnow(document.body, { density: defaultDensity, wind: -2 });
    snow.update({ wind: undefined });
    const hidden: Promise<boolean> = snow.hide();
  `,
  );
  execFileSync(
    "tsc",
    ["--noEmit", "--strict", "--exactOptionalPropertyTypes", "--module", "nodenext", "main.mts"],
    { cwd: app, stdio: "inherit" },
  );
});

test("exports each adapter, which only imports its own framework", async () => {
  const { exports, peerDependencies, peerDependenciesMeta } = JSON.parse(read("package.json"));
  const frameworks = {
    react: ["react"],
    vue: ["vue"],
    svelte: ["svelte"],
    solid: ["solid-js"],
    solid1: ["solid-js"],
  };
  for (const [name, expected] of Object.entries(frameworks)) {
    const files: Record<string, string> = exports[`./${name}`];
    for (const file of Object.values(files)) expect(existsSync(join(installed, file))).toBe(true);
    const chunks = await bundle(`export * from "snowfield/${name}"`);
    const imports = chunks.flatMap((chunk) => chunk.imports).filter((id) => /^[@\w]/.test(id));
    const packages = imports.map((id) => id.match(/^(@[^/]+\/)?[^/]+/)![0]);
    // Bundling leaves the names of our own files in the list too.
    const own = new Set(chunks.map(({ fileName }) => fileName));
    expect([...new Set(packages)].filter((id) => !own.has(id)).toSorted()).toEqual(expected);
  }
  // Optional, so nobody has to install a framework they don't use.
  for (const name of Object.keys(peerDependencies)) {
    expect(peerDependenciesMeta[name]).toEqual({ optional: true });
  }
});

test("ships Solid components as JSX, for each app to compile", () => {
  for (const name of ["solid", "solid1"]) expect(read(`dist/${name}.jsx`)).toContain("<div");
});

test("tells React that its component runs in the browser", () => {
  expect(read("dist/react.js")).toMatch(/^"use client";/);
});

/** Uses the types as an app would, with the versions in one of the playgrounds. */
async function checkTypes(name: string, playground: string) {
  const dir = join(app, `types-${playground}`);
  const modules = join(dir, "node_modules");
  cpSync(installed, join(modules, "snowfield"), { recursive: true });
  const { dependencies, devDependencies } = JSON.parse(
    readFileSync(join(root, "playground", playground, "package.json"), "utf8"),
  );
  const packages = Object.keys({ ...dependencies, ...devDependencies });
  for (const id of packages.filter((id) => id !== "snowfield")) {
    mkdirSync(dirname(join(modules, id)), { recursive: true });
    symlinkSync(join(root, "playground", playground, "node_modules", id), join(modules, id));
  }
  const propsType =
    name === "vue"
      ? "type Props = InstanceType<typeof Snow>['$props'];"
      : `import type { ComponentProps } from "${name.startsWith("solid") ? "solid-js" : name}";
         type Props = ComponentProps<typeof Snow>;`;
  const code = `
    import { defaultDensity } from "snowfield";
    import { Snow, type Snowfield, type SnowProps } from "snowfield/${name}";
    ${propsType}
    let field: Snowfield | undefined;
    export const all: Props = {
      density: (screen) => 0.3 * defaultDensity(screen),
      wind: undefined,
      size: [0.5, 1],
      shape: "dot",
      worker: false,
      workerUrl: new URL("https://example.com"),
      ${name === "react" ? "className" : "class"}: "snow",
      onCreate: (snow) => (field = snow),
    };
    field?.hide();
    export const own: SnowProps = { color: "red" };
    // These fail if the types are missing, as \`any\` allows everything.
    // @ts-expect-error: not a colour
    export const color: Props = { color: 1 };
    // @ts-expect-error: there is no such setting
    export const unknown: SnowProps = { flakes: 1 };
  `;
  writeFileSync(join(dir, "main.ts"), code);
  const compilerOptions = {
    target: "ES2022",
    lib: ["ES2022", "DOM", "DOM.Iterable"],
    module: "ESNext",
    moduleResolution: "bundler",
    types: [],
    strict: true,
    noEmit: true,
  };
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions, files: ["main.ts"] }),
  );
  const tsc = join(root, "node_modules/.bin/tsc");
  // Old frameworks have errors of their own, so only look at the app and ours.
  const { stdout } = await promisify(execFile)(tsc, ["-p", dir], { cwd: dir }).catch(
    (error) => error,
  );
  const ours = /^(main\.ts|node_modules\/snowfield\/|error )/;
  return String(stdout)
    .split("\n")
    .filter((line) => ours.test(line));
}

test.concurrent.for(
  ["react", "vue", "svelte", "solid", "solid1"].flatMap((name) => [
    [name, name] as const,
    [name, `${name}-oldest`] as const,
  ]),
)(
  "has types for %s with the versions in %s",
  { timeout: 60_000 },
  async ([name, playground], { expect }) => {
    expect(await checkTypes(name, playground)).toEqual([]);
  },
);

test("supports the versions of frameworks it's tested with", () => {
  const { peerDependencies } = JSON.parse(read("package.json"));
  const oldest = ["react", "vue", "svelte", "solid", "solid1"].flatMap((name) => {
    const file = join(root, "playground", `${name}-oldest`, "package.json");
    return Object.entries<string>(JSON.parse(readFileSync(file, "utf8")).dependencies);
  });
  for (const [name, version] of oldest) {
    if (name in peerDependencies) {
      expect(peerDependencies[name].split(" || ")).toContain(`^${version}`);
    }
  }
});

test("finds its worker, as a file and as text", async () => {
  expect(read("dist/index.js")).toMatch(/new URL\(["']\.\/worker\.js["'], import\.meta\.url\)/);
  const worker = read("dist/worker.js");
  // It must work as a single file.
  expect(worker).not.toMatch(/\b(import|export)\b/);
  const name = readdirSync(join(installed, "dist")).find((file) => file.startsWith("worker-text"))!;
  const { default: text } = await import(join(installed, "dist", name));
  expect(text.trim()).toBe(worker.trim());
});

test("ships shaders without their comments", () => {
  for (const file of ["dist/worker.js", "dist/page-view.js"]) {
    const shaders = read(file).match(/#version 300 es[^`]+/g)!;
    expect(shaders).toHaveLength(2);
    for (const shader of shaders) {
      expect(shader).toMatch(/^#version 300 es\n[^\n]+$/);
      expect(shader).not.toContain("//");
    }
  }
});

test("stays in the bundle of a worker that imports it", async () => {
  const [chunk] = await bundle("import 'snowfield/worker.js'");
  expect(chunk!.code).toContain("webgl2");
});

test("is left out of a bundle that does not use it", async () => {
  const [chunk] = await bundle("import { createSnow } from 'snowfield'");
  expect(chunk!.code.trim()).toBe("");
});

test("stays small", async () => {
  const chunks = await bundle("import { createSnow } from 'snowfield'; createSnow(document.body)");
  const size = (code: string) => gzipSync(code).length;
  const sizeOf = (name: string) => size(chunks.find((chunk) => chunk.name.startsWith(name))!.code);
  // What a visitor downloads, in gzipped bytes.
  expect(sizeOf("main")).toBeLessThan(2_500);
  expect(sizeOf("main") + size(read("dist/worker.js"))).toBeLessThan(6_600);
  expect(sizeOf("main") + sizeOf("page-view")).toBeLessThan(6_600);

  const most = sizeOf("main") + Math.max(size(read("dist/worker.js")), sizeOf("page-view"));
  for (const file of ["README.md", "demo/index.html"]) {
    const text = readFileSync(join(root, file), "utf8");
    expect(text, file).toContain(`${(most / 1000).toFixed(1)} KB gzipped`);
  }
});

test("adapters stay small", async () => {
  const size = async (code: string) => {
    const [main] = await bundle(code);
    return gzipSync(main!.code).length;
  };
  const core = await size('export { createSnow } from "snowfield"');
  // What each adds to the core in gzipped bytes, without the framework. For
  // Solid that's before its JSX is compiled.
  const limits = { react: 285, vue: 350, svelte: 390, solid: 270, solid1: 240 };
  for (const [name, limit] of Object.entries(limits)) {
    const adapter = await size(`export { Snow } from "snowfield/${name}"`);
    expect(adapter - core, name).toBeLessThan(limit);
  }
});
