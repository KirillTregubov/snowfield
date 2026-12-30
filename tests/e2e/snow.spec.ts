// How the snow behaves. The same everywhere, so this only runs in one app.
import { expect, type Page } from "@playwright/test";
import type { SnowSettings } from "../../src/core/index.ts";
import { test, expectSnow, inspect, look, mode } from "./helpers.ts";

// Without a graphics card, a screenshot of WebGL on the page takes a second.
test.describe.configure({ timeout: 40_000 });
const slow = { timeout: 12_000 };

async function open(page: Page, settings: SnowSettings = {}, query = "") {
  await page.goto(`/?settings=${encodeURIComponent(JSON.stringify(settings))}&${query}`);
  // Navigation can finish long before the worker creates its WebGL context.
  await mode(page);
}

const update = (page: Page, settings: SnowSettings) =>
  page.evaluate((changes) => window.snow.update(changes), settings);

const still = { speed: 0, wind: 0, spin: 0 };

/** Stop the snow in mid-air, and wait for that to reach the screen. */
async function freeze(page: Page) {
  // Two screenshots can both show the old frame. Red marks the stopped one.
  await update(page, { ...still, color: "red" });
  await expectRed(page);
}

/** Wait for snow that is all red. */
const expectRed = (page: Page, clip?: { x: number; y: number; width: number; height: number }) =>
  expect
    .poll(async () => {
      const { red, green, blue, coverage } = clip
        ? inspect(await page.screenshot({ clip }))
        : await look(page);
      return red > 100 && green < 5 && blue < 5 && coverage > 0.02;
    }, slow)
    .toBe(true);

const coverage = async (page: Page) => (await look(page)).coverage;

/** What `ready` said, and what draws the snow now. */
const modes = (page: Page) =>
  page.evaluate(async () => ({ first: await window.snow.ready, now: window.snow.mode }));

const canvases = (page: Page) => page.locator("#snow canvas");

const resize = (page: Page, width: number, height: number) =>
  page.locator("#snow").evaluate((host, size) => Object.assign(host.style, size), {
    width: `${width}px`,
    height: `${height}px`,
  });

/** Count draws separately for each canvas, on the page or in its worker. */
function countDraws() {
  const draws = new Map<WebGL2RenderingContext, number>();
  const { prototype } = WebGL2RenderingContext;
  const draw = prototype.drawArraysInstanced;
  prototype.drawArraysInstanced = function (...values) {
    draws.set(this, (draws.get(this) ?? 0) + 1);
    draw.apply(this, values);
  };
  return draws;
}

/** Every frame the browser shows while `action` runs. Only in Chromium. */
async function record(page: Page, action: () => Promise<unknown>) {
  const session = await page.context().newCDPSession(page);
  const frames: string[] = [];
  session.on("Page.screencastFrame", ({ data, sessionId }) => {
    frames.push(data);
    void session.send("Page.screencastFrameAck", { sessionId });
  });
  await page.evaluate(() => {
    document.body.style.background = "#000";
  });
  await page.evaluate(() => new Promise(requestAnimationFrame));
  await session.send("Page.startScreencast", { format: "png" });
  await action();
  await expect.poll(() => frames.length).toBeGreaterThan(2);
  await expect(canvases(page)).toHaveCount(1);
  const settled = frames.length;
  await expect.poll(() => frames.length).toBeGreaterThan(settled + 1);
  await session.send("Page.stopScreencast");
  return frames;
}

for (const worker of [true, false]) {
  test.describe(worker ? "in a worker" : "on the page", () => {
    const query = `worker=${worker}`;

    test("falls into an empty sky", async ({ page }) => {
      await open(page, still, query);
      expect(await mode(page)).toBe(worker ? "worker" : "page");
      expect(await coverage(page)).toBe(0);
      // Only the fall range can bring snow into view.
      await update(page, { speed: [0, 50] });
      await expectSnow(page);
    });

    test("is hidden from screen readers", async ({ page }) => {
      await open(page, {}, query);
      expect(await mode(page)).toBe(worker ? "worker" : "page");
      await expect(canvases(page)).toHaveCount(1);
      await expect(page.locator('#snow [aria-hidden="true"] canvas')).toHaveCount(1);
    });

    test("limits the pixel ratio and resets it to the default", async ({ page }) => {
      await open(page, { maxPixelRatio: 0.5 }, query);
      expect(await mode(page)).toBe(worker ? "worker" : "page");
      const width = await page.evaluate((inWorker) => (inWorker ? screen.width : 200), worker);
      const widths = () =>
        canvases(page).evaluateAll((all) =>
          all.map((canvas) => (canvas as HTMLCanvasElement).width),
        );
      await expect.poll(widths, slow).toEqual([Math.ceil(width / 2)]);
      await update(page, { maxPixelRatio: undefined });
      await expect.poll(widths, slow).toEqual([width]);
    });

    test("follows pixel ratio changes at the same CSS size", async ({ page, browserName }) => {
      test.skip(browserName !== "chromium", "only Chromium can change device scale through CDP");
      await open(page, {}, query);
      expect(await mode(page)).toBe(worker ? "worker" : "page");
      const session = await page.context().newCDPSession(page);
      const size = page.viewportSize()!;
      const css = worker ? size : { width: 200, height: 100 };
      const pixels = () =>
        canvases(page).evaluateAll((all) =>
          all.map((node) => {
            const canvas = node as HTMLCanvasElement;
            return [canvas.clientWidth, canvas.clientHeight, canvas.width, canvas.height];
          }),
        );
      for (const ratio of [1, 2, 1.5]) {
        await session.send("Emulation.setDeviceMetricsOverride", {
          ...size,
          deviceScaleFactor: ratio,
          mobile: false,
          screenWidth: size.width,
          screenHeight: size.height,
        });
        // Chromium needs a media change to recheck resolution without a resize.
        await page.emulateMedia({ colorScheme: ratio === 2 ? "dark" : "light" });
        await expect
          .poll(pixels, slow)
          .toEqual([[css.width, css.height, css.width * ratio, css.height * ratio]]);
      }
    });

    test("keeps every flake in place through a resize", async ({ page }) => {
      await open(page, {}, query);
      await expectSnow(page);
      await freeze(page);
      const { hash } = await look(page);
      await resize(page, 500, 300);
      // Check the newly exposed strip. The original canvas alone can't satisfy this.
      const strip = async () => {
        const box = (await page.locator("#snow").boundingBox())!;
        const image = await page.screenshot({
          clip: { x: box.x + 200, y: box.y, width: 300, height: 100 },
        });
        return inspect(image).coverage;
      };
      await expect.poll(strip, slow).toBeGreaterThan(0);
      await resize(page, 200, 100);
      await expect.poll(async () => (await look(page)).hash, slow).toBe(hash);
    });

    test("falls in an element that starts scaled down to nothing", async ({ page }) => {
      await page.addInitScript(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync("#snow { transform: scale(0) }");
        document.adoptedStyleSheets = [sheet];
      });
      await open(page, {}, query);
      expect(await mode(page)).toBe(worker ? "worker" : "page");
      await page.evaluate(() => {
        document.adoptedStyleSheets = [];
      });
      await expectSnow(page);
    });

    test("only draws while it can be seen", async ({ page }) => {
      await open(page, {}, query);
      await expectSnow(page);
      const draws = worker
        ? await page.workers()[0]!.evaluateHandle(countDraws)
        : await page.evaluateHandle(countDraws);
      const drawing = () =>
        draws.evaluate(async (counts) => {
          const total = () => Array.from(counts.values()).reduce((sum, n) => sum + n, 0);
          const before = total();
          for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
          return total() > before;
        });
      const move = (top: string) =>
        page.locator("#snow").evaluate((host, value) => (host.style.top = value), top);
      await expect.poll(drawing, slow).toBe(true);
      if (worker) {
        // Keep worker frames running so the browser can't pause them for us.
        const hideTab = (hidden: boolean) =>
          page.evaluate((value) => {
            Object.defineProperty(document, "hidden", { configurable: true, value });
            document.dispatchEvent(new Event("visibilitychange"));
          }, hidden);
        await hideTab(true);
        await expect.poll(drawing, slow).toBe(false);
        await hideTab(false);
        await expect.poll(drawing, slow).toBe(true);
      }
      await move("3000px");
      await expect.poll(drawing, slow).toBe(false);
      // Changes made meanwhile show when it's back.
      await update(page, { color: "red" });
      expect(await drawing()).toBe(false);
      await move("0");
      await expect.poll(drawing, slow).toBe(true);
      await expectRed(page);

      // Collapsed, or cut off by a parent that is.
      const style = (selector: string, values: Partial<CSSStyleDeclaration>) =>
        page.locator(selector).evaluate((el, v) => Object.assign((el as HTMLElement).style, v), {
          ...values,
        });
      await page.locator("#snow").evaluate((host) => {
        const parent = document.createElement("div");
        parent.id = "parent";
        parent.style.overflow = "hidden";
        host.replaceWith(parent);
        parent.append(host);
      });
      for (const [selector, collapsed, open] of [
        ["#snow", { height: "0" }, { height: "100px" }],
        ["#snow", { width: "0", height: "0" }, { width: "200px", height: "100px" }],
        ["#parent", { height: "0" }, { height: "" }],
      ] as const) {
        await expect.poll(drawing, slow).toBe(true);
        await style(selector, collapsed);
        await expect.poll(drawing, slow).toBe(false);
        await style(selector, open);
      }
      await expect.poll(drawing, slow).toBe(true);
      await expectSnow(page);
    });

    test("changes settings while it falls", async ({ page }) => {
      await open(page, {}, query);
      await expectSnow(page);
      await freeze(page);
      const greenest = async () => (await look(page)).green;

      const { coverage: before, totalRed: flakes } = await look(page);
      await update(page, { size: 3 });
      await expect.poll(() => coverage(page), slow).toBeGreaterThan(before * 1.5);
      // Only the largest flakes stay about as large.
      const large = await coverage(page);
      await update(page, { size: [0.1, 3] });
      await expect.poll(() => coverage(page), slow).toBeLessThan(large * 0.9);
      expect(await coverage(page)).toBeGreaterThan(0);
      await update(page, { size: undefined });
      await expect.poll(() => coverage(page), slow).toBe(before);
      // At the default sizes the arms cover more than a half-width dot, less than a full one.
      const light = async () => (await look(page)).totalRed;
      await update(page, { shape: "dot" });
      await expect.poll(light, slow).toBeLessThan(flakes * 0.8);
      expect(await light()).toBeGreaterThan(flakes * 0.2);
      await update(page, { shape: undefined });
      await expect.poll(light, slow).toBe(flakes);
      await update(page, { opacity: 0.5 });
      await expect.poll(async () => (await light()) / flakes, slow).toBeCloseTo(0.5, 1);
      await update(page, { opacity: 0 });
      await expect.poll(() => coverage(page), slow).toBe(0);
      // `undefined` puts a setting back to its default.
      await update(page, { opacity: undefined, color: undefined, size: undefined });
      await expect.poll(greenest, slow).toBeGreaterThan(200);
    });
  });
}

test.describe("at a fractional pixel ratio", () => {
  test.use({ deviceScaleFactor: 2, screen: { width: 1280, height: 720 } });

  test("keeps a canvas that covers the view despite rounding", async ({ page }) => {
    await open(page, { maxPixelRatio: 1.1 });
    expect(await mode(page)).toBe("worker");
    // 1034 device pixels divided by 1.1 comes to just under 940.
    await resize(page, 200, 940);
    const heights = () =>
      canvases(page).evaluateAll((all) =>
        all.map((canvas) => (canvas as HTMLCanvasElement).height),
      );
    await expect.poll(heights, slow).toEqual([1034]);
  });
});

test("a queued intersection change can't restart snow after destroy", async ({ page }) => {
  await open(page, {}, "stop");
  const frames = await page.evaluate(async () => {
    const { createSnow } = (await import(
      "snowfield" as string
    )) as typeof import("../../src/core/index.ts");
    const frame = window.requestAnimationFrame;
    const { promise, resolve } = Promise.withResolvers<void>();
    let calls = 0;
    // Firefox can deliver an entry queued before disconnect().
    window.IntersectionObserver = class extends IntersectionObserver {
      constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
        super((entries, observer) => {
          snow.destroy();
          window.requestAnimationFrame = (run) =>
            frame((time) => {
              calls++;
              run(time);
            });
          callback(entries, observer);
          resolve();
        }, options);
      }
    };
    const snow = createSnow(document.querySelector("#snow")!, { worker: false });
    await promise;
    await new Promise(frame);
    await new Promise(frame);
    return calls;
  });
  expect(frames).toBe(0);
  await expect(page.locator("#snow")).toBeEmpty();
});

test("waits for a size, even once the worker has answered", async ({ page }) => {
  await page.addInitScript(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync("#snow { width: 0 !important }");
    document.adoptedStyleSheets = [sheet];
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        this.addEventListener("message", ({ data }) => {
          if (data.type === "started") document.body.dataset.started = "yes";
        });
      }
    };
  });
  await page.goto("/");
  await expect(page.locator("body")).toHaveAttribute("data-started", "yes");
  await expect(page.locator("#snow")).not.toHaveAttribute("data-mode");
  await update(page, { color: "red" });
  await page.evaluate(() => {
    document.adoptedStyleSheets = [];
  });
  expect(await mode(page)).toBe("worker");
  await expectRed(page);
});

test("a wind range moves the snow", async ({ page }) => {
  await open(page);
  await expectSnow(page);
  await freeze(page);
  const { hash } = await look(page);
  // From 0, only what the range adds can move it.
  await update(page, { wind: [0, 20] });
  await expect.poll(async () => (await look(page)).hash, slow).not.toBe(hash);
  await expectRed(page);
});

test("fills a view larger than the screen", async ({ page }) => {
  await open(page, { density: 2000 });
  await expectSnow(page);
  const draws = await page.workers()[0]!.evaluateHandle(countDraws);
  const contexts = () =>
    draws.evaluate((counts) =>
      Array.from(counts, ([gl, count]) => ({ count, lost: gl.isContextLost() })),
    );
  await expect.poll(async () => (await contexts())[0]?.count ?? 0).toBeGreaterThan(0);
  await resize(page, 1700, 400);
  // A second canvas takes over, and the first goes away.
  await expect
    .poll(() => canvases(page).evaluateAll(([first]) => first!.getBoundingClientRect().width))
    .toBeGreaterThanOrEqual(1700);
  await expect(canvases(page)).toHaveCount(1);
  await expect
    .poll(async () => (await contexts()).map(({ lost }) => lost), slow)
    .toEqual([true, false]);
  const [old, next] = await contexts();
  await expect
    .poll(async () => (await contexts())[1]!.count, slow)
    .toBeGreaterThan(next!.count + 4);
  expect((await contexts())[0]).toEqual(old);
  await page.setViewportSize({ width: 1750, height: 500 });
  await expectSnow(page);
});

test("never goes blank while a larger canvas takes over", async ({ page, browserName }) => {
  test.skip(browserName !== "chromium", "only Chromium can record every frame");
  await open(page, { density: 2000 });
  await expectSnow(page);
  const frames = await record(page, () => resize(page, 1700, 700));
  for (const frame of frames)
    expect(inspect(Buffer.from(frame, "base64")).green).toBeGreaterThan(200);
});

test("replaces one canvas at a time, without going blank", async ({ page, browserName }) => {
  await open(page, { density: 2000 });
  await expectSnow(page);
  /** Change the pixel ratio many times at once, and then in every frame. */
  const change = () =>
    page.evaluate(async () => {
      const { snow } = window;
      const count = () => document.querySelectorAll("#snow canvas").length;
      let most = 0;
      for (let i = 1; i <= 40; i++) {
        if (i > 20) await new Promise(requestAnimationFrame);
        snow.update({ maxPixelRatio: 0.5 + i / 100 });
        most = Math.max(most, count());
      }
      return most;
    });
  let most = 0;
  const action = async () => (most = await change());
  const frames = browserName === "chromium" ? await record(page, action) : (await action(), []);
  expect(most).toBe(2);
  for (const frame of frames)
    expect(inspect(Buffer.from(frame, "base64")).green).toBeGreaterThan(100);
  // The last change counts, even when it came during a replacement.
  await expect
    .poll(() => canvases(page).evaluateAll(([canvas]) => (canvas as HTMLCanvasElement).width))
    .toBe(await page.evaluate(() => Math.ceil(Math.max(200, screen.width) * 0.9)));
  await expect(canvases(page)).toHaveCount(1);
});

// The old size also matches before ResizeObserver has asked for a new canvas.
async function expectFailedResize(page: Page, width: number, height: number) {
  const kept = await page.locator("#snow").evaluate(
    async (host, size) => {
      const original = host.querySelector("canvas")!;
      await new Promise<void>((resolve) => {
        const observer = new MutationObserver((changes) => {
          for (const change of changes) {
            for (const node of change.removedNodes) {
              if (node instanceof HTMLCanvasElement && node !== original) {
                observer.disconnect();
                resolve();
              }
            }
          }
        });
        observer.observe(original.parentNode!, { childList: true });
        host.style.width = size.width;
        host.style.height = size.height;
      });
      // Fit the old canvas again so changing colour won't request a replacement.
      host.style.width = `${original.offsetWidth}px`;
      host.style.height = "100px";
      await new Promise(requestAnimationFrame);
      await new Promise(requestAnimationFrame);
      return host.querySelector("canvas") === original;
    },
    { width: `${width}px`, height: `${height}px` },
  );
  expect(kept).toBe(true);
}

for (const [problem, fail] of [
  ["has no WebGL2", "return null"],
  ["loses its context", "gl.getExtension('WEBGL_lose_context').loseContext()"],
]) {
  test(`keeps its canvas when a new one ${problem}`, async ({ page, baseURL }) => {
    // The library's worker, but something is wrong with the second canvas.
    const worker = `import '${baseURL}/my-worker.js'
      const { getContext } = OffscreenCanvas.prototype
      let count = 0
      OffscreenCanvas.prototype.getContext = function (type, options) {
        const gl = getContext.call(this, type, options)
        if (type === 'webgl2' && ++count === 2) ${fail}
        return gl
      }`;
    const workerUrl = `data:text/javascript,${encodeURIComponent(worker)}`;
    await open(page, { density: 2000 }, `workerUrl=${encodeURIComponent(workerUrl)}`);
    expect(await mode(page)).toBe("worker");
    expect(page.workers().map((running) => running.url())).toEqual([workerUrl]);
    await expectSnow(page);
    const width = () =>
      canvases(page).evaluateAll((all) => all.map((canvas) => (canvas as HTMLElement).offsetWidth));
    const before = await width();
    await expectFailedResize(page, 1700, 100);
    await expect.poll(width).toEqual(before);
    await update(page, { color: "red" });
    await expectRed(page, { x: before[0]! - 100, y: 10, width: 90, height: 80 });
    expect(await width()).toEqual(before);
    // The next change tries again.
    await resize(page, 1710, 100);
    await expect.poll(width).toEqual([1710]);
  });
}

test("still fills its canvas after a new one of another shape fails", async ({ page, baseURL }) => {
  // The library's worker, but the third canvas loses its context.
  const worker = `import '${baseURL}/my-worker.js'
    const { getContext } = OffscreenCanvas.prototype
    let count = 0
    OffscreenCanvas.prototype.getContext = function (type, options) {
      const gl = getContext.call(this, type, options)
      if (type === 'webgl2' && ++count === 3) {
        gl.getExtension('WEBGL_lose_context').loseContext()
      }
      return gl
    }`;
  const workerUrl = `data:text/javascript,${encodeURIComponent(worker)}`;
  await open(page, { density: 2000 }, `workerUrl=${encodeURIComponent(workerUrl)}`);
  // Wide enough to need the snow's world twice, side by side.
  await resize(page, 1700, 100);
  const widths = () =>
    canvases(page).evaluateAll((all) => all.map((canvas) => (canvas as HTMLElement).offsetWidth));
  await expect.poll(widths, slow).toEqual([1700]);
  // Narrower, but taller than the screen.
  await expectFailedResize(page, 200, 900);
  await expect.poll(widths, slow).toEqual([1700]);
  await page.locator("#snow").evaluate((host) => (host.style.marginLeft = "-1300px"));
  await update(page, { color: "red" });
  await expectRed(page, { x: 300, y: 10, width: 90, height: 80 });
});

test("stops for good when it can't draw its first frame", async ({ page }) => {
  await page.addInitScript(() => {
    const counter = Object.assign(window, { draws: 0 });
    const { prototype } = WebGL2RenderingContext;
    const { getExtension, drawArraysInstanced } = prototype;
    // Without this, the first frame is drawn right away.
    prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      const extension = getExtension.call(this, name as "WEBGL_multi_draw");
      return name === "KHR_parallel_shader_compile" ? null : extension;
    } as typeof getExtension;
    prototype.drawArraysInstanced = function (...values) {
      counter.draws++;
      drawArraysInstanced.apply(this, values);
    };
    // Only the first try to draw the flakes fails.
    const { getContext } = OffscreenCanvas.prototype;
    let failed = false;
    OffscreenCanvas.prototype.getContext = function (this: OffscreenCanvas, type: "2d", options) {
      if (type === "2d" && !failed) {
        failed = true;
        return null;
      }
      return getContext.call(this, type, options);
    } as typeof getContext;
  });
  await open(page, {}, "worker=false");
  expect(await mode(page)).toBe("none");
  await page.waitForTimeout(300);
  expect(await page.evaluate(() => (window as unknown as { draws: number }).draws)).toBe(0);
});

test("switches to the page if the worker crashes after startup", async ({ page, baseURL }) => {
  const worker = `import '${baseURL}/my-worker.js'
    addEventListener('message', ({ data }) => {
      if (data.type === 'settings') throw new Error('Worker failed')
    })`;
  const workerUrl = `data:text/javascript,${encodeURIComponent(worker)}`;
  await open(page, {}, `workerUrl=${encodeURIComponent(workerUrl)}`);
  expect(await mode(page)).toBe("worker");
  await expectSnow(page);
  await update(page, { color: "red" });
  await expect.poll(() => page.workers().length).toBe(0);
  await expect(canvases(page)).toHaveCount(1);
  await expectRed(page);
  // `ready` only settles once, so it can't tell.
  expect(await modes(page)).toEqual({ first: "worker", now: "page" });
});

test("does not use a worker file from another version", async ({ page, baseURL }) => {
  const worker = `import '${baseURL}/my-worker.js'
    const { postMessage } = globalThis
    globalThis.postMessage = (message) =>
      postMessage(message.type === 'started' ? { ...message, version: 'old' } : message)`;
  const workerUrl = `data:text/javascript,${encodeURIComponent(worker)}`;
  const warning = page.waitForEvent("console", (message) => message.type() === "warning");
  await open(page, {}, `workerUrl=${encodeURIComponent(workerUrl)}`);
  expect((await warning).text()).toContain("another version");
  // The worker bundled with the package takes over.
  expect(await mode(page)).toBe("worker");
  await expect.poll(() => page.workers().map((running) => running.url())).not.toContain(workerUrl);
  await expect(canvases(page)).toHaveCount(1);
  await expectSnow(page);
});

test("keeps its shape in an element too tall for the graphics card", async ({ page }) => {
  // Low density, as the whole height is drawn.
  await open(page, { density: 10 }, "worker=false");
  await resize(page, 200, 40_000);
  const size = () =>
    canvases(page).evaluateAll(([first]) => {
      const canvas = first as HTMLCanvasElement;
      const { drawingBufferHeight } = canvas.getContext("webgl2")!;
      return { width: canvas.width, height: canvas.height, drawn: drawingBufferHeight };
    });
  await expect.poll(async () => (await size()).height, slow).toBeGreaterThan(1000);
  const { width, height, drawn } = await size();
  expect(height).toBe(drawn);
  expect(height / width).toBeGreaterThan(190);
  expect(height / width).toBeLessThan(210);
  // Back to full sharpness.
  await resize(page, 200, 100);
  await expect.poll(size, slow).toEqual({ width: 200, height: 100, drawn: 100 });
});

test("covers the whole window, above everything on the page", async ({ page }) => {
  await open(page);
  const { position, zIndex } = await page.evaluate(async () => {
    const { createSnow } = (await import(
      "snowfield" as string
    )) as typeof import("../../src/core/index.ts");
    await createSnow(document.body).ready;
    const { position, zIndex } = getComputedStyle(document.body.lastElementChild!);
    return { position, zIndex };
  });
  expect(position).toBe("fixed");
  expect(Number(zIndex)).toBeGreaterThan(1e9);
});

test("leaves no worker or canvas behind when the page keeps its canvas", async ({ page }) => {
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.transferControlToOffscreen = () => {
      throw new Error("No");
    };
  });
  await open(page);
  expect(await mode(page)).toBe("page");
  await expect(canvases(page)).toHaveCount(1);
  await expect.poll(() => page.workers().length).toBe(0);
  await page.evaluate(() => window.snow.destroy());
  expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
});

test("only uses a worker in Safari when asked to", async ({ page, browserName }) => {
  await open(page, {}, "worker=default");
  expect(await mode(page)).toBe(browserName === "webkit" ? "page" : "worker");
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "vendor", { value: "Apple Computer, Inc." });
  });
  await open(page, {}, "worker=default");
  expect(await mode(page)).toBe("page");
  await expectSnow(page);
  await open(page, {}, "worker=true");
  expect(await mode(page)).toBe("worker");
});

test("shows nothing to people who want less motion, and follows changes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  expect(await mode(page)).toBe("none");
  await expect(canvases(page)).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expectSnow(page);
  const { first, now } = await modes(page);
  expect(first).toBe("none");
  expect(now).toMatch(/worker|page/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(canvases(page)).toBeHidden();
  // Nobody hid it, but there's no snow.
  expect(await page.evaluate(() => [window.snow.hidden, window.snow.mode])).toEqual([
    false,
    "none",
  ]);
  await update(page, { respectReducedMotion: false });
  await expectSnow(page);
});

for (const worker of [true, false]) {
  test(`fades out for less motion, and back in, ${worker ? "in a worker" : "on the page"}`, async ({
    page,
  }) => {
    await open(page, {}, `worker=${worker}`);
    await expectSnow(page);
    await freeze(page);
    const { hash } = await look(page);
    const opacity = () =>
      page.locator("#snow > div").evaluate((layer) => Number(getComputedStyle(layer).opacity));
    /** Every step from one to the other, so not all at once. */
    const fade = async (reducedMotion: "reduce" | "no-preference") => {
      await page.emulateMedia({ reducedMotion });
      const seen: number[] = [];
      const end = reducedMotion === "reduce" ? 0 : 1;
      // Often enough to see the fade on a slow machine too.
      await expect
        .poll(async () => seen[seen.push(await opacity()) - 1], { ...slow, intervals: [20] })
        .toBe(end);
      expect(seen.some((value) => value > 0 && value < 1)).toBe(true);
    };
    await fade("reduce");
    await expect(canvases(page)).toBeHidden();
    await fade("no-preference");
    // The same flakes, in the same places.
    await expect.poll(async () => (await look(page)).hash, slow).toBe(hash);

    // Turning back halfway doesn't hide it later.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect.poll(opacity, { intervals: [20] }).toBeLessThan(1);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await expect.poll(opacity, slow).toBe(1);
    await page.waitForTimeout(200);
    await expect(canvases(page)).toBeVisible();

    // Destroying it doesn't wait for the fade.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.evaluate(() => window.snow.destroy());
    expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
  });
}

test.describe("while the page's shaders compile", () => {
  test.beforeEach(({ page }) =>
    page.addInitScript(() => {
      const COMPLETION_STATUS = 0x91b1;
      const { prototype } = WebGL2RenderingContext;
      const { getProgramParameter, getExtension, linkProgram } = prototype;
      const enabled = new WeakSet<WebGL2RenderingContext>();
      const linkedTooSoon = new WeakSet<WebGLProgram>();
      const state = Object.assign(window, { compiled: false, checks: 0, waits: 0 });
      prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
        if (name !== "KHR_parallel_shader_compile") {
          return getExtension.call(this, name as "WEBGL_multi_draw");
        }
        enabled.add(this);
        return { COMPLETION_STATUS_KHR: COMPLETION_STATUS };
      } as typeof getExtension;
      prototype.linkProgram = function (program) {
        if (!enabled.has(this)) linkedTooSoon.add(program);
        linkProgram.call(this, program);
      };
      prototype.getProgramParameter = function (program, name) {
        if (name === COMPLETION_STATUS) {
          state.checks++;
          // On an iPhone, this waits too if the extension came after linking.
          if (linkedTooSoon.has(program)) state.waits++;
          return state.compiled;
        }
        // Anything else holds up the page until it's done.
        if (!state.compiled) state.waits++;
        return getProgramParameter.call(this, program, name);
      };
    }),
  );
  const state = (page: Page) =>
    page.evaluate(() => {
      const { checks, waits } = window as unknown as { checks: number; waits: number };
      return { checks, waits };
    });

  test("doesn't hold up the page, and starts once they're done", async ({ page }) => {
    await page.goto("/?worker=false");
    await expect.poll(async () => (await state(page)).checks).toBeGreaterThan(3);
    expect((await state(page)).waits).toBe(0);
    await expect(page.locator("#snow[data-mode]")).toHaveCount(0);
    await update(page, { color: "red" });
    await page.evaluate(() => Object.assign(window, { compiled: true }));
    expect(await mode(page)).toBe("page");
    await expectRed(page);
  });

  test("can be destroyed", async ({ page }) => {
    await page.goto("/?worker=false");
    await expect.poll(async () => (await state(page)).checks).toBeGreaterThan(3);
    await page.evaluate(() => window.snow.destroy());
    expect(await mode(page)).toBe("none");
    expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
    const { checks } = await state(page);
    await page.waitForTimeout(200);
    expect((await state(page)).checks).toBe(checks);
  });
});

test("fails once, not on every frame, when its shaders are lost for good", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", ({ message }) => errors.push(message));
  await open(page, {}, "worker=false");
  await expectSnow(page);
  await page.evaluate(async () => {
    const canvas = document.querySelector<HTMLCanvasElement>("#snow canvas")!;
    const gl = canvas.getContext("webgl2")!;
    const extension = gl.getExtension("WEBGL_lose_context")!;
    const event = (type: string) =>
      new Promise((resolve) => canvas.addEventListener(type, resolve, { once: true }));
    const lost = event("webglcontextlost");
    extension.loseContext();
    await lost;
    const { getProgramParameter } = gl;
    gl.getProgramParameter = (program, name) =>
      name === gl.LINK_STATUS ? false : getProgramParameter.call(gl, program, name);
    // It can only be restored once the event is over.
    await new Promise((resolve) => setTimeout(resolve));
    const restored = event("webglcontextrestored");
    extension.restoreContext();
    await restored;
  });
  await expect.poll(() => errors.length).toBeGreaterThan(0);
  await page.waitForTimeout(500);
  expect(errors).toEqual([expect.stringContaining("Snow shader failed")]);
});

const actions = ["hide", "show", "update"] as const;
type Action = (typeof actions)[number];
/** Every way to do three of them in a row, repeats too. */
const orders: Action[][] = actions.flatMap((a) =>
  actions.flatMap((b) => actions.map((c) => [a, b, c])),
);

for (const worker of [true, false]) {
  const where = worker ? "in a worker" : "on the page";

  test(`comes back after losing its WebGL context ${where}`, async ({ page, baseURL }) => {
    // The library's worker, but it remembers the context, to lose it from outside.
    const script = `import '${baseURL}/my-worker.js'
      const { getContext } = OffscreenCanvas.prototype
      OffscreenCanvas.prototype.getContext = function (type, options) {
        const context = getContext.call(this, type, options)
        if (type === 'webgl2') globalThis.gl = context
        return context
      }`;
    const workerUrl = `data:text/javascript,${encodeURIComponent(script)}`;
    const query = worker ? `workerUrl=${encodeURIComponent(workerUrl)}` : "worker=false";
    await open(page, {}, query);
    await expectSnow(page);
    const lose = async () => {
      const gl: WebGL2RenderingContext =
        (globalThis as unknown as { gl?: WebGL2RenderingContext }).gl ??
        document.querySelector<HTMLCanvasElement>("#snow canvas")!.getContext("webgl2")!;
      const extension = gl.getExtension("WEBGL_lose_context")!;
      const event = (type: string) =>
        new Promise((resolve) => gl.canvas.addEventListener(type, resolve, { once: true }));
      const lost = event("webglcontextlost");
      extension.loseContext();
      await lost;
      // It can only be restored once the event is over.
      await new Promise((resolve) => setTimeout(resolve));
      const restored = event("webglcontextrestored");
      extension.restoreContext();
      await restored;
    };
    await (worker ? page.workers()[0]!.evaluate(lose) : page.evaluate(lose));
    await update(page, { color: "red" });
    await expectRed(page);
  });

  const checkOrders = (page: Page, orders: Action[][], loaded: boolean) =>
    page.evaluate(
      async ({ worker, orders, loaded }) => {
        const { createSnow } = (await import(
          "snowfield" as string
        )) as typeof import("../../src/core/index.ts");
        const host = document.querySelector<HTMLElement>("#snow")!;
        window.snow.destroy();
        const start = () => createSnow(host, { density: 100, worker });
        const skipFade = async () => {
          for (const animation of host.firstElementChild?.getAnimations() ?? []) {
            animation.finish();
            await animation.finished;
            await new Promise(requestAnimationFrame);
          }
        };
        // Without a graphics card, Firefox can refuse WebGL after many quick starts.
        let refused = false;
        let retries = 5;
        const { getContext } = HTMLCanvasElement.prototype;
        HTMLCanvasElement.prototype.getContext = function (
          this: HTMLCanvasElement,
          type: "webgl2",
        ) {
          const context = getContext.call(this, type, ...[...arguments].slice(1));
          refused ||= !context;
          return context;
        } as typeof getContext;
        const wrong: string[] = [];
        let snow: ReturnType<typeof start> | undefined;
        const queue = [...orders];
        for (let order = queue.shift(); order; order = queue.shift()) {
          snow ??= start();
          if (loaded) await snow.ready;
          for (const action of order) {
            if (action === "update") snow.update(loaded ? { size: 1.5 } : { maxPixelRatio: 0.5 });
            else void snow[action]();
          }
          const last = order.findLast((action) => action !== "update");
          const shown = last !== "hide";
          const mode = shown || loaded ? await snow.ready : undefined;
          await skipFade();
          const layer = host.firstElementChild;
          if (!layer) {
            snow.destroy();
            snow = undefined;
            if (refused && retries-- > 0) {
              queue.unshift(order);
              await new Promise((resolve) => setTimeout(resolve, 500));
            } else wrong.push(`${order.join(", ")}: no snow`);
            refused = false;
            continue;
          }
          const { display, opacity } = getComputedStyle(layer);
          // A change made before the view exists should reach the first canvas.
          if (!loaded && shown && order.includes("update")) {
            const width = layer.querySelector("canvas")?.width;
            const expected = Math.ceil((worker ? screen.width : host.clientWidth) / 2);
            if (width !== expected)
              wrong.push(`${order.join(", ")}: width ${width}, expected ${expected}`);
          }
          const result = {
            mode,
            layers: host.childElementCount,
            display,
            opacity,
            canvases: shown || loaded ? layer.childElementCount : undefined,
          };
          const expected = {
            mode: shown || loaded ? (worker ? "worker" : "page") : undefined,
            layers: 1,
            // Without a box nothing is drawn.
            display: shown ? "block" : "none",
            opacity: shown ? "1" : "0",
            canvases: shown || loaded ? 1 : undefined,
          };
          if (JSON.stringify(result) !== JSON.stringify(expected)) {
            wrong.push(`${order.join(", ")}: ${JSON.stringify(result)}`);
          }
          if (loaded) {
            snow.show();
            snow.update({ size: undefined });
            await skipFade();
          } else {
            snow.destroy();
            if (host.childElementCount) wrong.push(`${order.join(", ")}: left something behind`);
            snow = undefined;
          }
        }
        snow?.destroy();
        if (host.childElementCount) wrong.push("left something behind at the end");
        return wrong;
      },
      { worker, orders, loaded },
    );

  test(`hides, shows and updates in any order once it runs ${where}`, async ({ page }) => {
    await open(page);
    // All on the same snow, so it only starts once.
    expect(await checkOrders(page, orders, true)).toEqual([]);
  });

  for (const first of actions) {
    // Each order needs its own start here, so they're split up.
    test(`${first}, then any order while it loads ${where}`, async ({ page }) => {
      await open(page);
      const some = orders.filter((order) => order[0] === first);
      expect(await checkOrders(page, some, false)).toEqual([]);
    });
  }
}

test("leaves the layout and clicks of the page alone", async ({ page }) => {
  await open(page);
  await expectSnow(page);
  const hit = await page.locator("#snow").evaluate((host) => {
    const { left, top } = host.getBoundingClientRect();
    return document.elementFromPoint(left + 50, top + 50) === host;
  });
  expect(hit).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("hides and shows again when asked, with a fade", async ({ page }) => {
  // Without waiting for the fade.
  const call = (method: "hide" | "show") =>
    page.evaluate((name) => void window.snow[name](), method);
  const opacity = () =>
    page.locator("#snow > div").evaluate((layer) => Number(getComputedStyle(layer).opacity));
  await open(page);
  await expectSnow(page);
  await freeze(page);
  const { hash } = await look(page);

  await call("hide");
  // Asking twice doesn't turn it around.
  await call("hide");
  await expect.poll(opacity).toBeLessThan(1);
  await expect(canvases(page)).toBeHidden();
  // Changing something else doesn't bring it back.
  await update(page, { respectReducedMotion: false });
  await update(page, { respectReducedMotion: true });
  await expect(canvases(page)).toBeHidden();

  await call("show");
  await expect.poll(opacity, slow).toBe(1);
  // The same snow, not a new start.
  await expect.poll(async () => (await look(page)).hash, slow).toBe(hash);
});

test("hides with a setting, where only a change counts", async ({ page }) => {
  await open(page, { hidden: true });
  expect(await mode(page)).toBe("none");
  await expect(canvases(page)).toHaveCount(0);
  await update(page, { hidden: false });
  await expectSnow(page);
  const canvas = await canvases(page).elementHandle();

  const opacity = () =>
    page.locator("#snow > div").evaluate((layer) => Number(getComputedStyle(layer).opacity));
  await update(page, { hidden: true });
  await expect.poll(opacity, { intervals: [20] }).toBeLessThan(1);
  await expect(canvases(page)).toBeHidden();
  // `undefined` resets it, like any other setting.
  await update(page, { hidden: undefined });
  await expect(canvases(page)).toBeVisible();
  await expect.poll(opacity, slow).toBe(1);
  expect(await canvas!.evaluate((element) => element.isConnected)).toBe(true);

  const hidden = await page.evaluate(() => {
    const { snow } = window;
    const seen: boolean[] = [];
    const after = (change: () => unknown) => {
      change();
      seen.push(snow.hidden);
    };
    after(() => snow.hide());
    after(() => snow.update({ hidden: false, color: "red" }));
    after(() => snow.update({ hidden: true }));
    after(() => snow.show());
    after(() => snow.update({ hidden: true, color: "blue" }));
    after(() => snow.update({ hidden: false }));
    return seen;
  });
  expect(hidden).toEqual([true, true, true, false, false, false]);
  await expectSnow(page);
});

test("says when it has faded out, and whether it's hidden", async ({ page }) => {
  await open(page);
  const seen = await page.evaluate(async () => {
    const { snow } = window;
    const layer = document.querySelector("#snow > div")!;
    const state = () => [snow.hidden, snow.mode === "none", getComputedStyle(layer).opacity];
    const start = state();
    const both = await Promise.all([snow.hide(), snow.hide()]);
    const gone = state();
    const again = await snow.hide();
    snow.show();
    const back = state().slice(0, 2);
    // Only the last one gets to finish.
    const interrupted = snow.hide();
    snow.show();
    const last = snow.hide();
    const turns = [await interrupted, await last];
    snow.show();
    const cut = snow.hide();
    snow.show();
    return { start, both, gone, again, back, turns, cut: await cut, end: snow.hidden };
  });
  expect(seen).toEqual({
    start: [false, false, "1"],
    both: [true, true],
    gone: [true, true, "0"],
    again: true,
    back: [false, false],
    turns: [false, true],
    cut: false,
    end: false,
  });
  // Removing it right after leaves nothing behind.
  await page.evaluate(async () => {
    if (await window.snow.hide()) window.snow.destroy();
  });
  expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
});

test("showing it doesn't override reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await page.evaluate(() => {
    const { snow } = window;
    void snow.hide();
    snow.show();
  });
  await expect(canvases(page)).toHaveCount(0);
  // Hidden is hidden, even once the visitor allows motion.
  expect(await page.evaluate(() => window.snow.hide())).toBe(true);
  await page.evaluate(() => {
    matchMedia("(prefers-reduced-motion: reduce)").addEventListener("change", () => {
      document.body.dataset.motionChanged = "yes";
    });
  });
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(page.locator("body")).toHaveAttribute("data-motion-changed", "yes");
  expect(await page.evaluate(() => [window.snow.hidden, window.snow.mode])).toEqual([true, "none"]);
  await expect(page.locator("#snow")).toBeEmpty();
  await page.evaluate(() => window.snow.show());
  await expectSnow(page);
});

test("stops the worker and removes the canvas", async ({ page }) => {
  await page.goto("/");
  expect(await mode(page)).toBe("worker");
  await expect(page.locator("#snow canvas")).toHaveCount(1);
  expect(page.workers()).toHaveLength(1);
  await expectSnow(page);
  await page.evaluate(() => window.snow.destroy());
  expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
  await update(page, { size: 2 });
  await expect.poll(() => page.workers().length).toBe(0);
});

test("still uses a worker when its file does nothing", async ({ page }) => {
  await page.clock.install();
  await page.goto("/?workerUrl=data:text/javascript,");
  // It waits 10 seconds for the first worker before trying another.
  await page.clock.runFor(5000);
  await expect(page.locator("#snow")).not.toHaveAttribute("data-mode");
  await page.clock.runFor(6000);
  expect(await mode(page)).toBe("worker");
  await expect(page.locator("#snow canvas")).toHaveCount(1);
});

test("leaves the page alone without WebGL2", async ({ page }) => {
  await page.addInitScript(() => Reflect.deleteProperty(window, "WebGL2RenderingContext"));
  await page.goto("/");
  expect(await mode(page)).toBe("none");
  expect(await page.locator("#snow").evaluate((host) => host.childNodes.length)).toBe(0);
});

test("leaves nothing behind when stopped while loading", async ({ page }) => {
  await page.addInitScript(() => {
    const workers = Object.assign(window, { created: 0, stopped: 0 });
    window.Worker = class extends Worker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        workers.created++;
      }
      override terminate() {
        workers.stopped++;
        super.terminate();
      }
    };
  });
  await open(page, {}, "stop");
  expect(await modes(page)).toEqual({ first: "none", now: "none" });
  expect(
    await page.evaluate(() => {
      const { created, stopped } = window as unknown as { created: number; stopped: number };
      return { created, stopped };
    }),
  ).toEqual({ created: 1, stopped: 1 });
  await expect(page.locator("#snow")).toBeEmpty();
});
