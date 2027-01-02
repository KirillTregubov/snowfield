import type { ResolvedSettings, ScreenSize } from "./settings.ts";

/**
 * The snow itself, independent of how it's drawn.
 *
 * Flakes live in a fixed world anchored to the top-left of the overlay, and
 * the viewport is only a window onto it. Each flake's position is a pure
 * function of the clock, so a resize never moves, bunches up or respawns a
 * flake: it only reveals or hides part of a field that is already uniform.
 * Flakes wrap at the world's edges, which are always outside the view.
 *
 * The snow starts above the top edge and falls into an empty sky.
 */

/** Floats per flake; see `writeFlake` for the layout. */
export const FLAKE_FLOATS = 14;
export const SHAPES = 4;
/** Largest flake diameter in CSS px at size 1. */
export const MAX_SIZE = 12;
/** Smallest. On a 2x screen, just large enough for every branch to show. */
export const MIN_SIZE = 8;
const MAX_SWAY = 26;

/**
 * All motion repeats exactly after this many seconds, so the clock can wrap
 * before 32-bit floats in a shader lose sub-pixel precision.
 */
export const PERIOD = 2048;
/** A longer gap than this (hidden tab, stall) pauses the snow. */
const MAX_STEP = 0.1;

const mod = (a: number, b: number) => ((a % b) + b) % b;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

function mulberry32(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Sized from the screen, not the viewport, so it stays put while the window is
 * resized. A viewport that is larger anyway is filled with repeats.
 */
function createWorld(screenWidth: number, screenHeight: number, margin: number): ScreenSize {
  return {
    width: Math.max(1024, screenWidth, screenHeight) + margin * 2,
    height: Math.max(1024, screenHeight) + margin * 2,
  };
}

/** How far outside the view a flake may be and still sway back in. */
const marginFor = (maxSize: number, sway: number) =>
  Math.ceil(MAX_SWAY * sway + MAX_SIZE * maxSize);

export class SnowModel {
  margin = 0;
  world: ScreenSize = { width: 0, height: 0 };
  settings: ResolvedSettings;
  width = 0;
  height = 0;
  /** Flake attributes, `FLAKE_FLOATS` each. */
  flakes: Float32Array = new Float32Array(0);
  /** Goes up when `flakes` changes. */
  version = 0;
  // Clocks, in seconds at multiplier 1, wrapped to PERIOD. `fall` starts at 0
  // and then repeats its second PERIOD, as the first includes the start.
  fall = 0;
  drift = 0;
  // The same for what a range adds to its `min`, which every flake gets a part of.
  // Clocks only move on, so flakes never jump when a range changes.
  fallRange = 0;
  driftRange = 0;
  sway = 0;
  spin = 0;

  #random = mulberry32((Math.random() * 2 ** 32) | 0);
  #time = Math.random() * 1000;
  #length = 0;

  #screen: ScreenSize;

  constructor(settings: ResolvedSettings, screen: ScreenSize) {
    this.settings = settings;
    this.#screen = screen;
    this.#fit();
  }

  /** Flakes in `flakes`. */
  get length(): number {
    return this.#length;
  }

  /** Flakes to draw across the whole world. Most are outside the view. */
  get drawCount(): number {
    const { world, settings } = this;
    return Math.round((settings.density * world.width * world.height) / 1e6);
  }

  resize(width: number, height: number): void {
    this.width = width;
    this.height = height;
  }

  update(settings: ResolvedSettings): void {
    this.settings = settings;
    this.#fit();
  }

  /** Move the clocks on by `seconds` of real time. */
  advance(seconds: number): void {
    const dt = Math.min(Math.max(seconds, 0), MAX_STEP);
    const { speed, wind, spin } = this.settings;
    this.#time += dt;
    // Slow gusts shared by every flake, so the air seems to move as one. Too weak a
    // wind between them would drop every flake straight down at once.
    const t = this.#time;
    const gust = 0.28 * Math.sin(t * 0.19) + 0.17 * Math.sin(t * 0.47 + 1.3);
    const fall = (clock: number, rate: number) => {
      const next = clock + dt * rate;
      return next < PERIOD * 2 ? next : next - PERIOD;
    };
    const drift = (clock: number, rate: number) => mod(clock + dt * rate * (1 + gust), PERIOD);
    this.fall = fall(this.fall, speed[0]);
    this.fallRange = fall(this.fallRange, speed[1] - speed[0]);
    this.drift = drift(this.drift, wind[0]);
    this.driftRange = drift(this.driftRange, wind[1] - wind[0]);
    this.sway = mod(this.sway + dt * Math.sqrt((speed[0] + speed[1]) / 2), PERIOD);
    this.spin = mod(this.spin + dt * spin, PERIOD);
  }

  /** Offsets of the world repeats that overlap the view, usually only (0, 0). */
  get tiles(): [number, number][] {
    const { world, margin, width, height } = this;
    const tiles: [number, number][] = [];
    for (let y = 0; y - margin < height; y += world.height) {
      for (let x = 0; x - margin < width + margin; x += world.width) {
        tiles.push([x, y]);
      }
    }
    return tiles;
  }

  /** Make the world large enough, with enough flakes, for the settings. */
  #fit() {
    const { size, sway } = this.settings;
    if (marginFor(size[1], sway) > this.margin) {
      // With room to spare, as a new world means new places for the flakes.
      this.margin = marginFor(Math.max(3, size[1] * 1.5), Math.max(3, sway * 1.5));
      this.world = createWorld(this.#screen.width, this.#screen.height, this.margin);
      this.#length = 0;
      this.version++;
    }
    const needed = this.drawCount;
    if (needed <= this.#length) return;
    if (needed * FLAKE_FLOATS > this.flakes.length) {
      const grown = new Float32Array(Math.ceil(needed * 1.5) * FLAKE_FLOATS);
      grown.set(this.flakes);
      this.flakes = grown;
    }
    for (let i = this.#length; i < needed; i++) this.#writeFlake(i);
    this.#length = needed;
    this.version++;
  }

  #writeFlake(index: number) {
    const { flakes, world, margin } = this;
    const random = this.#random;
    const o = index * FLAKE_FLOATS;
    // Near flakes are larger, brighter and faster. Most are further away.
    const depth = random() ** 1.4;
    const vary = (amount: number) => 1 + (random() - 0.5) * 2 * amount;
    // Whole laps (or turns) per PERIOD, so the clock wraps without a jump.
    const laps = (perSecond: number, lap: number) => Math.round((perSecond * PERIOD) / lap);

    flakes[o] = random() * world.width;
    // Everything starts above the top edge, spread over one world height.
    // Below 0, a flake is waiting to enter the world and must not be drawn.
    // Likewise it reaches the next repeat down only after falling that far.
    const y = random() * world.height;
    // The radius of the largest flake, with room to grow a little.
    const clear = (MAX_SIZE * Math.max(3, this.settings.size[1])) / 2;
    flakes[o + 1] = y < margin - clear ? y : y - world.height;
    const fall = lerp(28, 50, depth) * vary(0.1);
    // Near flakes gain about as much drift as fall at the default speed. With less
    // they would seem to drop. It hardly varies, as that would undo the wind's `min`.
    const drift = lerp(9, 33, depth) * vary(0.1);
    flakes[o + 2] = (laps(fall, world.height) * world.height) / PERIOD;
    flakes[o + 3] = (laps(drift, world.width) * world.width) / PERIOD;
    // Sway: amplitude (px), frequency (turns/s), phase (turns)
    flakes[o + 4] = lerp(6, MAX_SWAY * 0.7, random());
    flakes[o + 5] = laps(lerp(0.07, 0.2, random()), 1) / PERIOD;
    flakes[o + 6] = random();
    // Spin: frequency (turns/s), phase (turns)
    flakes[o + 7] = laps(lerp(-0.09, 0.09, random()), 1) / PERIOD;
    flakes[o + 8] = random();
    // Look: diameter (px), opacity, shape
    flakes[o + 9] = lerp(MIN_SIZE, MAX_SIZE, depth);
    flakes[o + 10] = Math.min(lerp(0.55, 0.9, depth) * vary(0.1), 1);
    flakes[o + 11] = Math.floor(random() * SHAPES);
    // What the ranges add. The nearest flakes get the most speed, but any can get
    // the most wind.
    flakes[o + 12] = (laps(fall * depth, world.height) * world.height) / PERIOD;
    flakes[o + 13] = (laps(drift * random(), world.width) * world.width) / PERIOD;
  }
}
