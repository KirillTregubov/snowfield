import { join } from "node:path";
import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { selectedApps, appsDir, portOf, withPort } from "./tests/e2e/apps.ts";

// WebKit, the engine in Safari, doesn't start on every Linux.
const browsers = [
  "chromium",
  "firefox",
  ...(process.platform === "darwin" ? (["webkit"] as const) : []),
] as const;

const apps = selectedApps();
const config: PlaywrightTestConfig = defineConfig({
  testDir: "tests/e2e",
  fullyParallel: true,
  // More at once makes a computer stutter for whoever is using it.
  ...(process.env.CI ? {} : { workers: 2 }),
  timeout: 15_000,
  use: {
    trace: { mode: "retain-on-failure", screenshots: false, snapshots: false },
    screenshot: "only-on-failure",
  },
  projects: browsers.flatMap((browserName) =>
    apps.map((app) => ({
      name: `${app.name} ${browserName}`,
      // Firefox sometimes can't start WebGL on a machine without a graphics card.
      retries: process.env.CI && browserName === "firefox" ? 1 : 0,
      // Snow behaves the same in every app. Starting it doesn't.
      testIgnore: [
        ...(app.name === "html" ? [] : ["**/snow.spec.ts"]),
        // How the worker loads depends on the build tool, not on the framework.
        ...(app.oldest ? ["**/worker.spec.ts"] : []),
        ...(app.component ? [] : ["**/component.spec.ts"]),
      ],
      use: {
        browserName,
        baseURL: `http://localhost:${portOf(app)}`,
        // Chrome blocks Next.js's live reload on pages whose headers a test has
        // changed, which stops the page from starting.
        launchOptions:
          browserName === "chromium"
            ? { args: ["--disable-features=LocalNetworkAccessChecks"] }
            : {},
      },
    })),
  ),
  webServer: apps.map((app) => ({
    command: withPort(app, app.serve),
    cwd: join(appsDir, app.name),
    url: `http://localhost:${portOf(app)}`,
  })),
});

export default config;
