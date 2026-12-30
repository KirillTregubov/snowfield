// Renders the still, GIF and video in `public`. Needs ffmpeg and Playwright's Chromium.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { chromium } from "@playwright/test";
import { createServer } from "vite";

const run = promisify(execFile);
const root = fileURLToPath(new URL("..", import.meta.url));
const output = (name) => join(root, "public", name);
const FPS = 60;
const PAGES = 4;

const frames = await mkdtemp(join(tmpdir(), "snowfield-preview-"));
const server = await createServer({ root, logLevel: "error", server: { port: 0 } });
await server.listen();
const browser = await chromium.launch();

try {
  // Draws at twice the size, then scales down for smooth edges.
  const open = async () => {
    const page = await browser.newPage({
      viewport: { width: 1200, height: 630 },
      deviceScaleFactor: 2,
    });
    await page.goto(new URL("/preview/", server.resolvedUrls.local[0]).href);
    await page.waitForFunction(() => window.preview);
    return page;
  };
  const pages = await Promise.all(Array.from({ length: PAGES }, open));
  const count = FPS * (await pages[0].evaluate(() => window.preview.LOOP));
  await Promise.all(
    pages.map(async (page, first) => {
      for (let frame = first; frame < count; frame += PAGES) {
        await page.evaluate((time) => window.preview.draw(time), frame / FPS);
        const name = `${String(frame).padStart(4, "0")}.png`;
        await writeFile(join(frames, name), await page.screenshot());
      }
    }),
  );

  await pages[0].evaluate(() => window.preview.drawStill());
  await writeFile(join(frames, "still.png"), await pages[0].screenshot());

  const ffmpeg = (...args) => run("ffmpeg", ["-y", "-loglevel", "error", ...args]);
  const all = ["-framerate", String(FPS), "-i", join(frames, "%04d.png")];
  const small = "scale=1200:-1:flags=lanczos";
  await Promise.all([
    ffmpeg("-i", join(frames, "still.png"), "-vf", small, output("preview.png")),
    ffmpeg(
      ...all,
      "-vf",
      `${small},format=yuv420p`,
      "-c:v",
      "libx264",
      "-crf",
      "18",
      "-preset",
      "slow",
      "-movflags",
      "+faststart",
      output("preview.mp4"),
    ),
    // Without dithering, which would flicker and triple the size.
    ffmpeg(
      ...all,
      "-filter_complex",
      `fps=30,scale=1000:-1:flags=lanczos,split[a][b];[a]palettegen=stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`,
      output("preview.gif"),
    ),
  ]);
} finally {
  await browser.close();
  await server.close();
  await rm(frames, { recursive: true });
}
