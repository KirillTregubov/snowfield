import { federation } from "@module-federation/vite";
import { defineConfig } from "vite";

// The page loads its snow from another app, which is deployed somewhere else.
const url = process.env.REMOTE ?? "http://127.0.0.1:8080/remote/";
const shared = { snowfield: { singleton: true } };

const remote = {
  base: url,
  build: { outDir: "dist/remote", target: "esnext", rolldownOptions: { input: "src/snow.js" } },
  plugins: [
    federation({
      name: "remote",
      filename: "remoteEntry.js",
      exposes: { "./snow": "./src/snow.js" },
      shared,
      dts: false,
    }),
  ],
};

const host = {
  build: { outDir: "dist/host", target: "esnext" },
  plugins: [
    federation({
      name: "host",
      remotes: { remote: { type: "module", name: "remote", entry: `${url}remoteEntry.js` } },
      shared,
      dts: false,
    }),
  ],
};

export default defineConfig(({ mode }) => (mode === "remote" ? remote : host));
