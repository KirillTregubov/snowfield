// Install locked tools in a temporary workspace. Each app gets the packed library.
import { exec, execFile } from "node:child_process";
import { cpSync, globSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { promisify } from "node:util";
import { type App, appsDir, selectedApps, withPort } from "./apps.ts";

const root = resolve(import.meta.dirname, "../..");
const workspace = dirname(appsDir);
const playground = join(workspace, "playground");
const run = promisify(execFile);
const selected = selectedApps();

// Mirror only manifests so Bun can use the repository's complete dependency graph.
rmSync(appsDir, { recursive: true, force: true });
mkdirSync(workspace, { recursive: true });
for (const file of ["package.json", "bun.lock"]) cpSync(join(root, file), join(workspace, file));
rmSync(playground, { recursive: true, force: true });
for (const file of globSync(["demo/package.json", "playground/*/package.json"], { cwd: root })) {
  cpSync(join(root, file), join(workspace, file));
}
const packed = join(workspace, "packed");
rmSync(packed, { recursive: true, force: true });
mkdirSync(packed);
await Promise.all([
  run("bun", ["install", "--frozen-lockfile"], { cwd: workspace }),
  run("bun", ["pm", "pack", "--quiet", "--destination", packed], { cwd: root }),
]);
const tarball = join(
  packed,
  readdirSync(packed).find((file) => file.endsWith(".tgz"))!,
);
await run("tar", ["-xzf", tarball, "-C", packed, "--strip-components=1"]);
rmSync(tarball);

async function prepare(app: App) {
  const dir = join(appsDir, app.name);
  const source = join(root, "playground", app.playground);
  cpSync(source, dir, {
    recursive: true,
    filter: (path) =>
      !/\/(node_modules|dist|\.next|\.parcel-cache|\.mf|\.__mf__temp)(\/|$)/.test(
        path.slice(source.length),
      ),
  });
  // Both directories are two levels below the workspace, so relative links still work.
  const tools = join(playground, app.dependencies ?? app.playground);
  cpSync(join(tools, "package.json"), join(dir, "package.json"));
  const modules = join(dir, "node_modules");
  cpSync(join(tools, "node_modules"), modules, { recursive: true, verbatimSymlinks: true });
  const library = join(modules, "snowfield");
  rmSync(library, { recursive: true, force: true });
  cpSync(packed, library, { recursive: true });
  cpSync(join(packed, "dist/worker.js"), join(dir, "public/my-worker.js"));
  if (app.build) await promisify(exec)(withPort(app, app.build), { cwd: dir });
}

await Promise.all(selected.map(prepare));
