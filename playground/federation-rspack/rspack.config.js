import { ModuleFederationPlugin } from "@module-federation/enhanced/rspack";

// The page loads its snow from another app, which is deployed somewhere else.
const remote = process.env.REMOTE ?? "http://127.0.0.1:8080/remote/";
const shared = { snowfield: { singleton: true } };

export default [
  {
    name: "remote",
    entry: {},
    output: {
      path: `${import.meta.dirname}/dist/remote`,
      publicPath: remote,
      uniqueName: "remote",
    },
    plugins: [
      new ModuleFederationPlugin({
        name: "remote",
        filename: "remoteEntry.js",
        exposes: { "./snow": "./src/snow.js" },
        shared,
        dts: false,
      }),
    ],
  },
  {
    name: "host",
    entry: "./src/main.js",
    output: { path: `${import.meta.dirname}/dist/host`, publicPath: "/", uniqueName: "host" },
    plugins: [
      new ModuleFederationPlugin({
        name: "host",
        remotes: { remote: `remote@${remote}remoteEntry.js` },
        shared,
        dts: false,
      }),
    ],
  },
];
