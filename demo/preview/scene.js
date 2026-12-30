// The preview's snow, drawn by the library's own renderer. The library's snow takes
// half an hour to repeat, so this one has its own paths, which loop in seconds.
import "@fontsource-variable/familjen-grotesk";
import { createRenderer } from "../../src/core/renderer.ts";
import { resolveSettings } from "../../src/core/settings.ts";

const WIDTH = 1200;
const HEIGHT = 630;
const MARGIN = 32;
/** Seconds until the picture repeats. */
const LOOP = 6;

/**
 * A flake falls for `laps` loops. That many copies share its path, one loop
 * apart, so when the picture repeats each copy is where the next one was.
 */
const layers = [
  { laps: 2, paths: 8, size: 12.5, opacity: 0.95, wind: 20 },
  { laps: 3, paths: 10, size: 9.5, opacity: 0.8, wind: 14 },
  { laps: 4, paths: 12, size: 7, opacity: 0.6, wind: 10 },
];

/** The still has flakes of its own, which stay clear of these. */
const keepClear = [
  { left: 80, top: 140, right: 830, bottom: 295 },
  { left: 80, top: 322, right: 575, bottom: 372 },
  // The cabin and its smoke.
  { left: 620, top: 465, right: 695, bottom: 565 },
];

let seed = 7;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const between = (min, max) => min + (max - min) * random();

function createPath(layer) {
  const seconds = layer.laps * LOOP;
  return {
    ...layer,
    seconds,
    start: random() * seconds,
    // Crosses the middle in view, so no flake is wasted off to the side.
    x: between(0, WIDTH) - (layer.wind * seconds) / 2,
    size: layer.size * between(0.9, 1.1),
    opacity: layer.opacity * between(0.9, 1),
    sway: between(6, 16),
    // Turns a second, as in the library.
    swings: between(0.07, 0.2),
    swayPhase: random(),
    spin: between(-0.09, 0.09),
    angle: random(),
    shape: Math.floor(random() * 4),
  };
}

/** Every copy of the flake at `time`. */
const copies = (path, time) =>
  Array.from({ length: path.laps }, (_, copy) => {
    const age = (path.start + time + copy * LOOP) % path.seconds;
    const done = age / path.seconds;
    const phase = path.swayPhase + age * path.swings;
    return {
      x: path.x + path.wind * age,
      y: done * (HEIGHT + MARGIN * 2) - MARGIN,
      phase,
      // As the shader does it.
      seenX:
        path.x +
        path.wind * age +
        path.sway * (Math.sin(phase * Math.PI * 2) + 0.35 * Math.sin(phase * Math.PI * 4 + 1.7)),
      angle: path.angle + age * path.spin,
    };
  });

const times = [0, 1, 2, 3, 4, 5].map((step) => (step * LOOP) / 6);
const distance = (a, b) => Math.hypot(a.seenX - b.seenX, a.y - b.y);
const inTheWay = ({ seenX, y }) =>
  keepClear.some(
    ({ left, top, right, bottom }) =>
      seenX > left - 18 && seenX < right + 18 && y > top - 18 && y < bottom + 18,
  );

/** Spread the loop's paths apart, but let the still have uneven gaps. */
function createPaths(still) {
  const moments = still ? [0] : times;
  const paths = [];
  const placed = moments.map(() => []);
  // Nothing repeats in the still, so its flakes need no copies.
  const used = still
    ? layers.map((layer) => ({ ...layer, laps: 1, paths: layer.paths * 1.5 }))
    : layers;
  for (const layer of used) {
    for (let i = 0; i < layer.paths; i++) {
      let best;
      let bestRoom = -Infinity;
      for (let attempt = 0; attempt < 600; attempt++) {
        const path = createPath(layer);
        let room = Infinity;
        moments.forEach((time, index) => {
          for (const flake of copies(path, time)) {
            for (const other of placed[index]) {
              room = Math.min(room, distance(flake, other));
            }
            if (still && inTheWay(flake)) room = -1;
          }
        });
        if (room > bestRoom) [best, bestRoom] = [path, room];
        if (still && room >= 68) break;
      }
      paths.push(best);
      moments.forEach((time, index) => placed[index].push(...copies(best, time)));
    }
  }
  return paths;
}

const loop = createPaths(false);
seed = 23;
const still = createPaths(true);
const canvas = document.querySelector("canvas");
const renderer = createRenderer(canvas);
renderer.resize(WIDTH * devicePixelRatio, HEIGHT * devicePixelRatio, devicePixelRatio);

// What the renderer reads from a `SnowModel`. The clocks stand still, as the
// flakes are placed anew for each frame.
const SPACE = 400;
const model = {
  settings: resolveSettings({ size: 2.2 }, { width: WIDTH, height: HEIGHT }),
  world: { width: WIDTH + SPACE * 2, height: HEIGHT + SPACE * 2 },
  margin: SPACE,
  fall: 0,
  drift: 0,
  fallRange: 0,
  driftRange: 0,
  sway: 0,
  spin: 0,
  tiles: [[0, 0]],
  version: 0,
};

/** Draws the loop at `time`, in seconds, or the still. */
function draw(time, paths = loop) {
  // The layout is in `writeFlake` in model.ts.
  const flakes = paths.flatMap((path) =>
    copies(path, time).map(({ x, y, phase, angle }) => {
      const place = [x + SPACE, y + SPACE, 0, 0];
      const motion = [path.sway, 0, phase, 0];
      const look = [angle, path.size, path.opacity, path.shape];
      return [...place, ...motion, ...look, 0, 0];
    }),
  );
  model.flakes = new Float32Array(flakes.flat());
  model.drawCount = flakes.length;
  model.version++;
  renderer.draw(model);
}

await Promise.all([
  document.fonts.load('600 190px "Familjen Grotesk Variable"'),
  document.fonts.ready,
]);
await document.querySelector("img").decode();

window.preview = { draw, drawStill: () => draw(0, still), LOOP };
draw(0);
// Plays when opened by hand.
if (!navigator.webdriver) {
  requestAnimationFrame(function play(now) {
    requestAnimationFrame(play);
    draw((now / 1000) % LOOP);
  });
}
