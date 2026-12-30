import { expect, test } from "vitest";
import { FLAKE_FLOATS, PERIOD, SnowModel } from "../../src/core/model.ts";
import { resolveSettings, type SnowSettings } from "../../src/core/settings.ts";

const screen = { width: 1920, height: 1080 };
const resolve = (settings: SnowSettings) => resolveSettings(settings, screen);
const create = (settings: SnowSettings = {}) => new SnowModel(resolve(settings), screen);
const written = (model: SnowModel) =>
  Array.from(model.flakes.subarray(0, model.length * FLAKE_FLOATS));
/** Flake values by their place in `writeFlake`. */
const column = (model: SnowModel, index: number) =>
  written(model).filter((_, i) => i % FLAKE_FLOATS === index);

test("starts with an empty sky", () => {
  const model = create({ density: 1000 });
  expect(model.fall).toBe(0);
  // Between the world's top edge and its margin is above the view.
  for (const y of column(model, 1)) expect(y - model.margin).toBeLessThan(-12);

  for (const size of [10, 20]) {
    const large = create({ density: 1000, size });
    const diameters = column(large, 9);
    const bottoms = column(large, 1).map((y, i) => y - large.margin + (diameters[i]! * size) / 2);
    expect(bottoms.length).toBeGreaterThan(0);
    expect(Math.max(...bottoms)).toBeLessThan(0);
  }
});

test("a resize changes nothing but the view", () => {
  const model = create();
  model.advance(0.05);
  const before = { flakes: written(model), world: model.world, fall: model.fall };
  model.resize(300, 200);
  model.resize(2500, 1400);
  expect({ flakes: written(model), world: model.world, fall: model.fall }).toEqual(before);
});

test("more snow keeps the flakes that are there", () => {
  const model = create({ density: 100 });
  const before = written(model);
  model.update(resolve({ density: 1000 }));
  expect(model.length).toBe(model.drawCount);
  expect(written(model).slice(0, before.length)).toEqual(before);
  model.update(resolve({ density: 100 }));
  expect(model.drawCount * FLAKE_FLOATS).toBe(before.length);
});

test("the largest usual settings keep the world", () => {
  const model = create();
  const { world } = model;
  model.update(resolve({ size: 3, sway: 3 }));
  expect(model.world).toBe(world);
});

test("huge flakes get a world with room for them", () => {
  const model = create();
  const { margin, version } = model;
  model.update(resolve({ size: [1, 40] }));
  expect(model.margin).toBeGreaterThan(Math.max(margin, 40 * 12));
  expect(model.version).toBeGreaterThan(version);
  expect(model.length).toBe(model.drawCount);
});

test("every flake moves whole laps per period, so the clock can wrap", () => {
  const model = create({ density: 200 });
  const whole = (value: number) => expect(Math.abs(value - Math.round(value))).toBeLessThan(1e-3);
  for (const index of [2, 12]) {
    for (const speed of column(model, index)) whole((speed * PERIOD) / model.world.height);
  }
  for (const index of [3, 13]) {
    for (const speed of column(model, index)) whole((speed * PERIOD) / model.world.width);
  }
  for (const turns of column(model, 5)) whole(turns * PERIOD);
  for (const turns of column(model, 7)) whole(turns * PERIOD);
});

/** How far each flake has fallen and drifted, as the shader works it out. */
const moved = (model: SnowModel) => {
  const [fall, drift, moreFall, moreDrift] = [2, 3, 12, 13].map((index) => column(model, index));
  return fall!.map((_, i) => ({
    fall: fall![i]! * model.fall + moreFall![i]! * model.fallRange,
    drift: drift![i]! * model.drift + moreDrift![i]! * model.driftRange,
  }));
};

test("a new range changes how flakes move on, not where they are", () => {
  const model = create();
  for (let i = 0; i < 50; i++) model.advance(0.1);
  const before = moved(model);
  model.update(resolve({ speed: [0, 5], wind: [-3, 4] }));
  expect(moved(model)).toEqual(before);
});

test("near flakes get the most of the speed range", () => {
  const model = create({ density: 1000, speed: [0, 1], wind: 0 });
  model.advance(0.1);
  const sizes = column(model, 9);
  const flakes = moved(model).map(({ fall }, i) => ({ fall, size: sizes[i]! }));
  const nearest = flakes.filter(({ size }) => size > 11.5);
  const furthest = flakes.filter(({ size }) => size < 8.5);
  expect(nearest.length).toBeGreaterThan(0);
  expect(furthest.length).toBeGreaterThan(0);
  expect(Math.min(...nearest.map(({ fall }) => fall))).toBeGreaterThan(
    Math.max(...furthest.map(({ fall }) => fall)),
  );
});

test("a wind range blows both ways, whatever the size", () => {
  const model = create({ density: 1000, wind: [-1, 1] });
  const clocks = { drift: 0, driftRange: 0 };
  // Past the wrap of a clock that runs backwards.
  model.advance(0.1);
  clocks.drift = model.drift - PERIOD;
  clocks.driftRange = model.driftRange;
  const base = column(model, 3);
  const more = column(model, 13);
  const right = base.filter((drift, i) => drift * clocks.drift + more[i]! * clocks.driftRange > 0);
  expect(right.length / base.length).toBeCloseTo(0.5, 1);
});

test("a long gap pauses the snow", () => {
  const model = create({ speed: 1 });
  model.advance(60);
  expect(model.fall).toBeCloseTo(0.1);
});

test("keeps the rest of the step when the fall clocks wrap", () => {
  const model = create({ speed: [1, 3] });
  model.fall = model.fallRange = 2 * PERIOD - 0.05;
  model.advance(0.1);
  expect(model.fall).toBeCloseTo(PERIOD + 0.05);
  expect(model.fallRange).toBeCloseTo(PERIOD + 0.15);
});

test.for([
  { speed: 0, wind: 0, spin: 0 },
  { speed: 1, wind: -1, spin: 1 },
  { speed: 1, wind: 1, spin: -1 },
  { speed: 1e4, wind: -1e4, spin: -1e4 },
  { speed: [0, 1e4], wind: 1e4, spin: 1e4 },
  { speed: 1e4, wind: [-1e4, 1e4], spin: 0 },
] as const)("clocks stay within range with speed $speed, wind $wind and spin $spin", (settings) => {
  const model = create({ density: 1, ...settings });
  for (let i = 0; i < 100; i++) {
    model.advance(0.1);
    expect(model.fall).toBeGreaterThanOrEqual(0);
    expect(model.fall).toBeLessThan(PERIOD * 2);
    expect(model.fallRange).toBeGreaterThanOrEqual(0);
    expect(model.fallRange).toBeLessThan(PERIOD * 2);
    for (const clock of [model.drift, model.driftRange, model.sway, model.spin]) {
      expect(clock).toBeGreaterThanOrEqual(0);
      expect(clock).toBeLessThan(PERIOD);
    }
  }
  // Once a flake is in the world it must not go back to waiting above it.
  if (settings.speed === 1e4) expect(model.fall).toBeGreaterThanOrEqual(PERIOD);
});

test.for([
  [1, 1],
  [390, 844],
  [1920, 1080],
  [5000, 1080],
  [800, 9000],
  [5000, 9000],
] as const)("repeats cover a %i by %i view, and no more than needed", ([width, height]) => {
  const model = create();
  model.resize(width, height);
  const { tiles, world, margin } = model;
  // Each repeat starts a margin before the part of the view it covers.
  const columns = Math.ceil((width + 2 * margin) / world.width);
  const rows = Math.ceil((height + margin) / world.height);
  expect(tiles).toHaveLength(columns * rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      expect(tiles).toContainEqual([column * world.width, row * world.height]);
    }
  }
});
