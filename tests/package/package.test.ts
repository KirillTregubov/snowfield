// What npm would publish. Packing builds it first, through `prepack`.
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";
import { publint } from "publint";
import { build } from "rolldown";
import { afterAll, beforeAll, expect, test } from "vitest";

const root = resolve(import.meta.dirname, "../..");
const app = mkdtempSync(join(tmpdir(), "snowfield-package-"));
const installed = join(app, "node_modules/snowfield");
let tarball: Buffer;

const read = (file: string) => readFileSync(join(installed, file), "utf8");

/** Bundle an app that has the package installed. */
async function bundle(code: string) {
  const input = join(app, "main.js");
  writeFileSync(input, code);
  const { output } = await build({ input, write: false, output: { minify: true } });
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
