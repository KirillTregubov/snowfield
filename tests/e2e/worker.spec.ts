import { expect, type Page } from "@playwright/test";
import { apps } from "./apps.ts";
import { test, expectSnow, mode } from "./helpers.ts";

async function setPolicy(page: Page, policy: string) {
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() !== "document") return route.fallback();
    const response = await route.fetch();
    const headers = { ...response.headers(), "content-security-policy": policy };
    await route.fulfill({ response, headers });
  });
}

test("draws in a worker", async ({ page }) => {
  await page.goto("/");
  expect(await mode(page)).toBe("worker");
  await expectSnow(page);
});

test("draws on the page when asked to", async ({ page }) => {
  await page.goto("/?worker=false");
  expect(await mode(page)).toBe("page");
  await expectSnow(page);
});

test("uses a worker file the site hosts", async ({ page }) => {
  await page.goto("/?workerUrl=/my-worker.js");
  expect(await mode(page)).toBe("worker");
  // Firefox gives the address as it was passed.
  const running = page.workers().map((worker) => new URL(worker.url(), page.url()).pathname);
  expect(running).toContain("/my-worker.js");
  await expectSnow(page);
});

test("still uses a worker when its file is missing", async ({ page }) => {
  await page.goto("/?workerUrl=/missing.js");
  expect(await mode(page)).toBe("worker");
  await expect(page.locator("#snow canvas")).toHaveCount(1);
  await expectSnow(page);
});

test("works when security rules only allow workers from the site", async ({ page }, info) => {
  const { noWorkerFile } = apps.find(({ name }) => info.project.name.startsWith(`${name} `))!;
  await setPolicy(page, "worker-src 'self'");
  await page.goto("/");
  expect(await mode(page)).toBe(noWorkerFile ? "page" : "worker");
});

test("a worker file the site hosts works with those rules", async ({ page }) => {
  await setPolicy(page, "worker-src 'self'");
  await page.goto("/?workerUrl=/my-worker.js");
  expect(await mode(page)).toBe("worker");
  await expectSnow(page);
});

test("a missing worker file changes nothing with those rules", async ({ page }, info) => {
  const { noWorkerFile } = apps.find(({ name }) => info.project.name.startsWith(`${name} `))!;
  await setPolicy(page, "worker-src 'self'");
  await page.goto("/?workerUrl=/missing.js");
  expect(await mode(page)).toBe(noWorkerFile ? "page" : "worker");
  await expect(page.locator("#snow canvas")).toHaveCount(1);
  await expectSnow(page);
});

test("draws on the page when security rules block workers", async ({ page }) => {
  await setPolicy(page, "worker-src 'none'");
  await page.goto("/");
  expect(await mode(page)).toBe("page");
  await expectSnow(page);
});
