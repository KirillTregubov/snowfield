import { tmpdir } from "node:os";
import { join } from "node:path";

/** Copies of the playgrounds, outside the repo so they can't borrow from it. */
export const appsDir: string = join(tmpdir(), "snowfield-e2e", "apps");

export interface App {
  name: string;
  /** Folder in `playground/`. */
  playground: string;
  /** `PORT` is replaced here and in `serve`. */
  build?: string;
  serve: string;
  /** Use another workspace's dependencies with the same source files. */
  dependencies?: string;
  /** Its files, or its remote app, come from 127.0.0.1, which is another origin. */
  cdn?: boolean;
  /** The worker file can't be used here, so it starts from text. */
  noWorkerFile?: boolean;
  /** Shows the snow with a framework's component. */
  component?: boolean;
  /** Its HTML comes from a server or build, with the component in it. */
  prerendered?: boolean;
  /** The same as another app apart from the framework's version. */
  oldest?: boolean;
}

const x = "bun x --no-install";
const files = `node ${join(import.meta.dirname, "static.ts")} PORT`;

/** A framework's playground: rendered in the browser in dev, and first on a server in the build. */
const component = (playground: string): App[] => [
  {
    name: `${playground}-dev`,
    playground,
    serve: `${x} vite --port PORT --strictPort`,
    component: true,
  },
  {
    name: `${playground}-build`,
    playground,
    build: "bun run build",
    serve: `${files} dist`,
    component: true,
    prerendered: true,
  },
  {
    // The oldest version in `peerDependencies`.
    name: `${playground}-oldest`,
    playground,
    build: "bun run build",
    serve: `${files} dist`,
    dependencies: `${playground}-oldest`,
    component: true,
    prerendered: true,
    oldest: true,
  },
];

export const apps: App[] = [
  // No build tool.
  { name: "html", playground: "html", serve: `${files} . public` },
  {
    name: "html-cdn",
    playground: "html",
    serve: `${files} . public --cdn`,
    cdn: true,
    noWorkerFile: true,
  },

  {
    name: "vite-dev",
    playground: "vanilla",
    serve: `${x} vite --port PORT --strictPort`,
  },
  {
    name: "vite-build",
    playground: "vanilla",
    build: `${x} vite build`,
    serve: `${files} dist`,
  },
  {
    // Vite before 8 loses the worker file of a package in dev.
    name: "vite-7-dev",
    playground: "vanilla",
    // Vite warns about the lost file on every page.
    serve: `${x} vite --port PORT --strictPort --logLevel error`,
    dependencies: "vite7",
    noWorkerFile: true,
  },
  {
    name: "vite-cdn",
    playground: "vanilla",
    build: `${x} vite build --base http://127.0.0.1:PORT/`,
    serve: `${files} dist`,
    cdn: true,
    noWorkerFile: true,
  },

  {
    name: "next-dev",
    playground: "next",
    serve: `${x} next dev --port PORT --hostname localhost`,
    component: true,
    prerendered: true,
  },
  {
    name: "next-build",
    playground: "next",
    build: `${x} next build`,
    serve: `${x} next start --port PORT --hostname localhost`,
    component: true,
    prerendered: true,
  },
  {
    name: "next-build-webpack",
    playground: "next",
    build: `${x} next build --webpack`,
    serve: `${x} next start --port PORT --hostname localhost`,
    component: true,
    prerendered: true,
  },

  {
    name: "webpack-dev",
    playground: "webpack",
    serve: `${x} webpack serve --mode development --port PORT --host localhost`,
  },
  {
    name: "webpack-build",
    playground: "webpack",
    build: "bun run build",
    serve: `${files} public dist`,
  },
  {
    name: "rspack-dev",
    playground: "rspack",
    serve: `${x} rspack serve --mode development --port PORT --host localhost`,
  },
  {
    name: "rspack-build",
    playground: "rspack",
    build: "bun run build",
    serve: `${files} public dist`,
  },
  {
    name: "parcel-dev",
    playground: "parcel",
    // Its server has no folder for plain files, but it does serve `dist`.
    build: "cp -r public dist",
    serve: `${x} parcel src/index.html --port PORT --host localhost`,
  },
  {
    name: "parcel-build",
    playground: "parcel",
    build: "bun run build",
    serve: `${files} dist public`,
  },
  {
    name: "esbuild",
    playground: "esbuild",
    build: "bun run build",
    serve: `${files} public dist`,
    // esbuild doesn't copy the worker file to its output.
    noWorkerFile: true,
  },

  // The snow comes from an app on another origin.
  {
    name: "federation-rspack",
    playground: "federation-rspack",
    build: "REMOTE=http://127.0.0.1:PORT/remote/ bun run build",
    serve: `${files} public dist/host dist`,
    cdn: true,
    noWorkerFile: true,
  },
  {
    name: "federation-vite",
    playground: "federation-vite",
    build: "REMOTE=http://127.0.0.1:PORT/remote/ bun run build",
    serve: `${files} public dist/host dist`,
    // It uses the page's own copy of the library, so the worker file loads.
    cdn: true,
  },

  ...component("react"),
  ...component("vue"),
  ...component("svelte"),
  ...component("solid"),
  ...component("solid1"),
];

export const portOf = (app: App): number => 4700 + apps.indexOf(app);

export const withPort = (app: App, command: string): string =>
  command.replaceAll("PORT", String(portOf(app)));

/** Keep ports stable even when preparing a single playground. */
export function selectedApps() {
  const name = process.env.SNOWFIELD_APP;
  if (!name) return apps;
  const app = apps.find((candidate) => candidate.name === name);
  if (!app) throw new Error(`Unknown SNOWFIELD_APP: ${name}`);
  return [app];
}
