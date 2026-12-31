import { expect, type Page } from "@playwright/test";
import type { SnowOptions } from "../../src/core/index.ts";
import { apps } from "./apps.ts";
import { expectSnow, look, mode, test } from "./helpers.ts";

declare global {
  interface Window {
    /** Set by the playgrounds with a component. `null` removes it. */
    setOptions(options: SnowOptions | null): void;
    /** Sets state that the component's `density` function reads. */
    setDensity(density: number): void;
    /** Changes one end of the `size` range, in place where the framework allows it. */
    setLargest(size: number): void;
  }
}

// The same as in the playgrounds. Safari only uses a worker when asked to.
const fast: SnowOptions = { speed: 10, worker: true };

const setOptions = (page: Page, options: SnowOptions | null) =>
  page.evaluate((next) => window.setOptions(next), options);

const greenest = async (page: Page) => (await look(page)).green;

/** Errors and warnings, which is how frameworks report failed hydration. */
function watchConsole(page: Page) {
  const problems: string[] = [];
  page.on("pageerror", (error) => problems.push(String(error)));
  page.on("console", (message) => {
    if (!["error", "warning"].includes(message.type())) return;
    if (message.location().url.endsWith("/favicon.ico")) return;
    // Firefox says this on every page of Next.js's dev server, even without snow.
    if (message.text().includes("microtasks on this page was reordered")) return;
    problems.push(message.text());
  });
  return problems;
}

test("changes settings without restarting, and resets those removed", async ({ page }) => {
  await page.goto("/");
  await mode(page);
  await expectSnow(page);
  const canvas = await page.locator("#snow canvas").elementHandle();
  const snow = await page.evaluateHandle(() => window.snow);

  await setOptions(page, { ...fast, color: "red" });
  await expect.poll(() => greenest(page), { timeout: 8000 }).toBe(0);
  await expectSnow(page);
  // Without `color`, rather than with `color: undefined`.
  await setOptions(page, fast);
  await expect.poll(() => greenest(page), { timeout: 8000 }).toBeGreaterThan(200);
  await setOptions(page, { ...fast, opacity: 0 });
  await expect.poll(async () => (await look(page)).coverage, { timeout: 8000 }).toBe(0);
  await setOptions(page, fast);
  await expectSnow(page);

  await expect(page.locator("#snow canvas")).toHaveCount(1);
  expect(await canvas!.evaluate((element) => element.isConnected)).toBe(true);
  expect(await snow.evaluate((first) => first === window.snow)).toBe(true);
});

test("hides and comes back with a prop, without restarting", async ({ page }) => {
  await page.goto("/");
  await mode(page);
  await expectSnow(page);
  const canvas = page.locator("#snow canvas");
  const first = await canvas.elementHandle();
  await setOptions(page, { ...fast, hidden: true });
  await expect(canvas).toBeHidden();
  await setOptions(page, fast);
  await expectSnow(page);
  // A change to another prop keeps it hidden.
  await page.evaluate(() => void window.snow.hide());
  await setOptions(page, { ...fast, color: "red" });
  await expect(canvas).toBeHidden();
  expect(await first!.evaluate((element) => element.isConnected)).toBe(true);
});

test("follows state read inside a density function", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await mode(page);
  await expectSnow(page);
  await page.evaluate(() => window.setDensity(0));
  await expect.poll(async () => (await look(page)).coverage, { timeout: 8000 }).toBe(0);
  await page.evaluate(() => window.setDensity(4000));
  await expectSnow(page);
  expect(problems).toEqual([]);
});

test("follows a change to one end of a range", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await mode(page);
  await expectSnow(page);
  const coverage = async () => (await look(page)).coverage;
  expect(await coverage()).toBeLessThan(0.3);
  // Much larger takes seconds to draw without a graphics card.
  await page.evaluate(() => window.setLargest(6));
  await expect.poll(coverage, { timeout: 8000 }).toBeGreaterThan(0.4);
  expect(problems).toEqual([]);
});

test("stops the snow when removed, and starts again when added", async ({ page }) => {
  await page.goto("/");
  await mode(page);
  await expect(page.locator("#snow canvas")).toHaveCount(1);
  await expectSnow(page);
  const before = page.workers().length;
  await setOptions(page, null);
  await expect(page.locator("#snow")).toBeEmpty();
  await expect.poll(() => page.workers().length).toBe(before - 1);
  await setOptions(page, fast);
  await expect(page.locator("#snow canvas")).toHaveCount(1);
  await expectSnow(page);
  expect(page.workers()).toHaveLength(before);
});

test("leaves nothing behind when removed while loading", async ({ page }) => {
  await page.goto("/");
  await mode(page);
  const before = page.workers().length;
  await setOptions(page, null);
  await expect(page.locator("#snow")).toBeEmpty();
  await setOptions(page, fast);
  await setOptions(page, null);
  await expect(page.locator("#snow")).toBeEmpty();
  await expect.poll(() => page.workers().length).toBe(before - 1);
});

test("covers its parent and lets clicks through", async ({ page }) => {
  await page.goto("/");
  await mode(page);
  const host = page.locator("#snow > .flakes");
  expect(await host.boundingBox()).toEqual(await page.locator("#snow").boundingBox());
  await expect(host).toHaveCSS("pointer-events", "none");
});

test("logs no errors or warnings", async ({ page }) => {
  const problems = watchConsole(page);
  await page.goto("/");
  await mode(page);
  await expectSnow(page);
  await setOptions(page, { ...fast, color: "red" });
  await expect.poll(() => greenest(page), { timeout: 8000 }).toBe(0);
  expect(problems).toEqual([]);
  await setOptions(page, null);
  await expect(page.locator("#snow")).toBeEmpty();
  // Firefox says this when the snow frees WebGL, which it does on purpose.
  expect(problems.filter((text) => !text.includes("WebGL context was lost"))).toEqual([]);
});

test("is in the HTML from the server, without any snow", async ({ request }, info) => {
  const app = apps.find(({ name }) => info.project.name.startsWith(`${name} `))!;
  test.skip(!app.prerendered, "Rendered in the browser");
  const html = await (await request.get("/")).text();
  expect(html).toMatch(
    /<div[^>]* id="snow"[^>]*>(<!--.*?-->)?<div[^>]*class="flakes ?"[^>]*><\/div>/,
  );
});
