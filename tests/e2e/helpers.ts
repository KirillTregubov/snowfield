import { expect, type Page, test as base } from "@playwright/test";
import { PNG } from "pngjs";
import type { Snowfield } from "../../src/core/index.ts";

declare global {
  interface Window {
    /** Set by every playground. */
    snow: Snowfield;
  }
}

export const mode = (page: Page): Promise<string | null> =>
  page.locator("#snow[data-mode]").getAttribute("data-mode");

/** Read Playwright's PNG directly, without sending it back to the browser. */
export function inspect(image: Buffer) {
  const { width, height, data } = PNG.sync.read(image);
  let bright = 0;
  let red = 0;
  let green = 0;
  let blue = 0;
  let totalRed = 0;
  let hash = 0;
  for (let i = 0; i < data.length; i += 4) {
    const r = data[i]!;
    const g = data[i + 1]!;
    const b = data[i + 2]!;
    if (Math.max(r, g, b) > 100) bright++;
    red = Math.max(red, r);
    green = Math.max(green, g);
    blue = Math.max(blue, b);
    totalRed += r;
    hash = (Math.imul(hash, 31) + (r << 16) + (g << 8) + b) | 0;
  }
  return { width, height, coverage: bright / (width * height), red, green, blue, totalRed, hash };
}

const latest = new WeakMap<Page, ReturnType<typeof inspect>>();

/** The host, which is black, as it is on screen. */
export async function look(page: Page) {
  const result = inspect(await page.locator("#snow").screenshot());
  latest.set(page, result);
  return result;
}

export const test = base.extend({
  page: async ({ page }, use, info) => {
    await use(page);
    if (info.status === info.expectedStatus) return;
    const host = await page
      .evaluate(() => {
        const snow = document.querySelector<HTMLElement>("#snow");
        return {
          mode: snow?.dataset.mode ?? "pending",
          canvases: Array.from(snow?.querySelectorAll("canvas") ?? [], ({ width, height }) => ({
            width,
            height,
          })),
        };
      })
      .catch(() => null);
    await info.attach("snow", {
      contentType: "application/json",
      body: JSON.stringify({ host, lastSample: latest.get(page) }, null, 2),
    });
  },
});

export async function expectSnow(page: Page): Promise<void> {
  const coverage = async () => (await look(page)).coverage;
  const threshold = 0.02;
  // Give WebKit time to capture the first frame before polling.
  if ((await coverage()) > threshold) return;
  await expect.poll(coverage, { timeout: 8000 }).toBeGreaterThan(threshold);
}
