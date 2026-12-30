import { lessMotion } from "./less-motion.js";

/** What the graph shows, in ms. */
const SPAN = 5000;
const FREEZE = 2000;
/** How long to keep watching after a freeze, so the recovery shows too. */
const AFTER = 1000;

const button = document.querySelector("#freeze");
const result = document.querySelector("#result");
const canvas = document.querySelector("#waits");
const snowLabel = document.querySelector("#snow-label");
const freezeSubtitle = document.querySelector("#freeze-title span");

/** When each frame was drawn. The page and the worker share this clock. */
const clock = () => performance.timeOrigin + performance.now();
/** Longer than what's shown, as a peak can start out of view. */
const KEEP = SPAN + FREEZE + 1000;
/** How wide a peak is at least, or the shortest couldn't be seen. */
const WIDTH = 60;

/** Collects frames, and a peak for every late one. */
class Track {
  frames = [];
  peaks = [];
  /** The stretches without a pause, each drawn as its own line. */
  spans = [];
  #pausedAt = clock();
  #paused = true;

  add(time) {
    const { frames, peaks, spans } = this;
    // The worker can still report frames from before a pause.
    if (time < this.#pausedAt || time <= frames.at(-1)) return;
    if (this.#paused) spans.push({ start: time, end: time });
    const span = spans.at(-1);
    span.end = time;
    // The first frame after a pause isn't late.
    const wait = this.#paused ? 0 : time - frames.at(-1);
    this.#paused = false;
    // What's usual depends on the screen, which can also change speed. Few enough
    // frames to follow that quickly.
    const recent = frames.slice(-20);
    const waits = recent.slice(1).map((frame, index) => frame - recent[index]);
    const usual = waits.sort((a, b) => a - b)[waits.length >> 1];
    frames.push(time);
    if (wait > usual * 1.5) {
      const peak = { start: Math.max(time - Math.max(wait, WIDTH), span.start), end: time, wait };
      const last = peaks.at(-1);
      // Peaks that overlap would merge into a block, so keep the tallest.
      if (!last || peak.start >= last.end - 1) peaks.push(peak);
      else if (wait > last.wait) peaks[peaks.length - 1] = peak;
    }
    while (frames[0] < time - KEEP) frames.shift();
    while (peaks[0]?.end < time - KEEP) peaks.shift();
    while (spans[0].end < time - KEEP) spans.shift();
  }

  /** Leaves a gap until the next frame. */
  pause() {
    this.#pausedAt = clock();
    this.#paused = true;
  }
}

const pageTrack = new Track();
const snowTrack = new Track();
let mode = "none";
/** How far the graph is behind after a freeze. */
let lag = 0;
let freeze;

export function setMode(next) {
  if (next !== mode) {
    snowTrack.pause();
    // An old result would sit under the wrong label.
    if (button.ariaDisabled !== "true") result.textContent = "";
  }
  mode = next;
  freezeSubtitle.textContent = {
    worker: "The snow keeps falling.",
    page: "The snow freezes too.",
    none: "Watch the frame delay.",
  }[mode];
  snowLabel.textContent = {
    worker: "Snow, in a worker",
    page: "Snow, on the page",
    none: "Snow, not running",
  }[mode];
}

// Take the worker's frames before the library sees them.
window.Worker = class extends Worker {
  constructor(...options) {
    super(...options);
    this.addEventListener("message", (event) => {
      if (!event.data?.frames) return;
      event.stopImmediatePropagation();
      // The snow still draws while it fades out.
      if (mode !== "worker") return;
      for (const time of event.data.frames) snowTrack.add(time);
    });
  }
};

/** How high a wait reaches, from 0 to 1. Stretched, so short ones show too. */
const heightOf = (wait) => Math.min(Math.sqrt(wait / FREEZE), 1.05);

/** Draws the last few seconds up to `end`, with a peak for every late frame. */
function draw(end) {
  const px = devicePixelRatio;
  const width = Math.round(canvas.clientWidth * px);
  const height = Math.round(canvas.clientHeight * px);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const ctx = canvas.getContext("2d");
  ctx.clearRect(0, 0, width, height);

  const left = 44 * px;
  const top = 16 * px;
  const bottom = height - 14 * px;
  const x = (time) => left + (1 - (end - time) / SPAN) * (width - left);
  const y = (wait) => bottom - heightOf(wait) * (bottom - top);

  const style = getComputedStyle(canvas);
  const color = (name) => style.getPropertyValue(name);
  ctx.font = `${12 * px}px ${style.fontFamily}`;
  ctx.textBaseline = "middle";
  for (const wait of [0, 100, 500, 2000]) {
    ctx.fillStyle = color("--soft");
    ctx.fillText(`${wait / 1000} s`, 10 * px, y(wait));
    ctx.fillStyle = color("--fill");
    ctx.fillRect(left, Math.round(y(wait)), width - left, px);
  }

  ctx.save();
  ctx.beginPath();
  ctx.rect(left, 0, width - left, height);
  ctx.clip();
  ctx.lineJoin = "round";
  // The snow goes on top, as it stays low while the page's line climbs. When the
  // page draws the snow they're the same, so the page's line shows around it.
  for (const [track, name, thickness] of [
    [pageTrack, "--gold", mode === "page" ? 6 : 2],
    [snowTrack, "--ink", 2],
  ]) {
    ctx.strokeStyle = color(name);
    ctx.lineWidth = thickness * px;
    ctx.beginPath();
    for (const span of track.spans) {
      ctx.moveTo(x(span.start), y(0));
      for (const { start, end: tip, wait } of track.peaks) {
        if (tip < span.start || tip > span.end) continue;
        ctx.lineTo(x(start), y(0));
        ctx.lineTo(x(tip), y(wait));
        ctx.lineTo(x(tip), y(0));
      }
      ctx.lineTo(x(span.end), y(0));
    }
    ctx.stroke();
  }
  ctx.restore();
}

// Frames still count while the graph is out of view, but there's no need to draw it.
let inView = false;
new IntersectionObserver((entries) => {
  inView = entries.at(-1).isIntersecting;
}).observe(canvas);

let lastTick = clock();

requestAnimationFrame(function tick() {
  requestAnimationFrame(tick);
  const now = clock();
  const elapsed = now - lastTick;
  lastTick = now;
  // Glide to catch up instead of jumping, unless the tab was away for long.
  // That's a sudden slide, so not for people who prefer less motion.
  if (lessMotion.matches) lag = 0;
  else if (elapsed > 100) lag = elapsed < SPAN ? lag + elapsed : 0;
  else lag *= Math.exp(-elapsed / 200);
  pageTrack.add(now);
  if (mode === "page") snowTrack.add(now);
  // The worker reports in batches, so stay a little behind it.
  if (inView) draw(now - lag - 150);
});

// Nothing is drawn in a hidden tab, which isn't the same as being late.
document.addEventListener("visibilitychange", () => {
  if (document.hidden) return;
  lastTick = clock();
  lag = 0;
  freeze = undefined;
  pageTrack.pause();
  snowTrack.pause();
});

/** The longest wait for a frame that was at least partly during the freeze. */
function longestWait(track) {
  if (track.frames.length === 0) return;
  // The last frame may still be waiting for its next one.
  const times = [...track.frames, clock()];
  const waits = times.slice(1).map((time, index) => {
    const before = times[index];
    return time > freeze.start && before < freeze.end ? time - before : 0;
  });
  return Math.max(...waits);
}

/** Goes by what was measured, not by the settings. */
function describe() {
  // Frames from before it stopped may still be in the graph.
  if (mode === "none") return "There's no snow to compare.";
  // Without frames since, it can't tell a frozen snow from a broken measurement.
  if (!(snowTrack.frames.at(-1) > freeze.end)) return "The snow couldn't be measured.";
  const longest = longestWait(snowTrack);
  if (longest < FREEZE / 2) return "The page froze. The snow didn't.";
  return mode === "page" ? "The snow froze too, because the page draws it." : "The snow froze too.";
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

button.addEventListener("click", async () => {
  if (button.ariaDisabled === "true") return;
  button.ariaDisabled = "true";
  button.textContent = "Freezing…";
  const startedWith = mode;
  result.textContent = {
    worker: "Watch the snow. The page is frozen.",
    page: "The page draws the snow, so it stops too.",
    none: "",
  }[mode];
  freeze = undefined;
  // Show the new text, and some normal frames to compare with.
  await wait(1000);

  const start = clock();
  while (clock() - start < FREEZE);
  freeze = { start, end: clock() };

  await wait(AFTER);
  result.textContent = mode === startedWith && freeze ? describe() : "";
  button.textContent = "Freeze the page";
  button.ariaDisabled = "false";
});
