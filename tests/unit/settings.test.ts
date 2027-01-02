import { expect, test } from "vitest";
import { SnowModel } from "../../src/core/model.ts";
import {
  defaultDensity,
  type ResolvedSettings,
  resolveSettings,
  sameSettings,
  type SnowSettings,
} from "../../src/core/settings.ts";

const phone = { width: 390, height: 844 };
const laptop = { width: 1920, height: 1080 };

/** Flakes on one screen. */
const flakes = (screen: { width: number; height: number }) =>
  (defaultDensity(screen) * screen.width * screen.height) / 1e6;

test("four times the screen has twice the flakes", () => {
  const large = { width: phone.width * 2, height: phone.height * 2 };
  expect(flakes(large) / flakes(phone)).toBeCloseTo(2);
  expect(flakes(phone)).toBeCloseTo(177.7, 1);
  expect(flakes(laptop)).toBeCloseTo(445.8, 1);
});

test("screens smaller than a phone are no denser", () => {
  expect(defaultDensity({ width: 200, height: 200 })).toBe(defaultDensity(phone));
});

test("missing and undefined settings use the defaults", () => {
  const defaults = resolveSettings({}, laptop);
  expect(defaults).toMatchObject({ color: "#fff", opacity: 1, maxPixelRatio: 3 });
  expect(defaults).toMatchObject({
    shape: "flake",
    size: [0.5, 1],
    speed: [0.8, 1.6],
    wind: [0.6, 1.6],
    sway: 0.6,
    spin: 0.6,
  });
  expect(defaults.density).toBe(defaultDensity(laptop));
  expect(resolveSettings({ size: undefined, density: undefined }, laptop)).toEqual(defaults);
});

test("density can be a number or a function of the screen", () => {
  expect(resolveSettings({ density: 7 }, laptop).density).toBe(7);
  expect(resolveSettings({ density: ({ width }) => width / 10 }, laptop).density).toBe(192);
});

test("equal size ranges are the same settings", () => {
  const resolve = (max: number) => resolveSettings({ size: [0.5, max] }, laptop);
  expect(sameSettings(resolve(2), resolve(2))).toBe(true);
  expect(sameSettings(resolve(2), resolve(3))).toBe(false);
});

test("new functions with the same result are the same settings", () => {
  const resolve = () => resolveSettings({ density: () => 50 }, laptop);
  expect(sameSettings(resolve(), resolve())).toBe(true);
  expect(sameSettings(resolve(), resolveSettings({ density: 51 }, laptop))).toBe(false);
});

test.for<[SnowSettings, Partial<ResolvedSettings>]>([
  [{ density: -1 }, { density: 0 }],
  [{ density: Number.NaN }, { density: 0 }],
  [{ density: () => Number.NaN }, { density: 0 }],
  [{ opacity: -1 }, { opacity: 0 }],
  [{ opacity: 5 }, { opacity: 1 }],
  [{ shape: "dot" }, { shape: "dot" }],
  [{ size: 2 }, { size: [2, 2] }],
  [{ size: -1 }, { size: [0.05, 0.05] }],
  [{ size: 0 }, { size: [0.05, 0.05] }],
  [{ size: [0.2, 3] }, { size: [0.2, 3] }],
  // Not typed as a number, but plain JavaScript might pass it.
  [{ size: "2" as unknown as number }, { size: [2, 2] }],
  [{ size: [3, 0.2] }, { size: [0.2, 3] }],
  [{ size: [0, Infinity] }, { size: [0.05, 50] }],
  [{ size: [Number.NaN, 1] }, { size: [0.05, 1] }],
  [{ speed: 2 }, { speed: [2, 2] }],
  [{ speed: -2 }, { speed: [0, 0] }],
  [{ speed: [3, -1] }, { speed: [0, 3] }],
  [{ sway: -2 }, { sway: 0 }],
  [{ wind: -2 }, { wind: [-2, -2] }],
  [{ wind: [2, -1] }, { wind: [-1, 2] }],
  [{ wind: Number.NaN }, { wind: [0, 0] }],
  [{ spin: -2 }, { spin: -2 }],
  [{ spin: Number.NaN }, { spin: 0 }],
  [{ maxPixelRatio: 0 }, { maxPixelRatio: 0.5 }],
])("%o becomes %o", ([settings, expected]) => {
  expect(resolveSettings(settings, laptop)).toEqual({
    ...resolveSettings({}, laptop),
    ...expected,
  });
});

test("empty ranges stay within limits", () => {
  // Plain JavaScript can pass an empty array.
  const empty = [] as unknown as [number, number];
  expect(resolveSettings({ size: empty, speed: empty, wind: empty }, laptop)).toMatchObject({
    size: [0.05, 0.05],
    speed: [0, 0],
    wind: [0, 0],
  });
});

test("endless values become the largest usable ones", () => {
  const all = (value: number) => ({
    density: () => value,
    size: value,
    speed: value,
    wind: value,
    sway: value,
    spin: value,
  });
  const most = resolveSettings(all(Infinity), laptop);
  for (const value of Object.values(most).flat()) {
    if (typeof value === "number") expect(value).toBeLessThan(1e5);
  }
  expect(resolveSettings(all(-Infinity), laptop)).toMatchObject({
    density: 0,
    wind: [-1000, -1000],
  });

  // All the limits together still fit in memory and keep the clocks valid.
  const model = new SnowModel(most, laptop);
  model.advance(0.1);
  expect(model.flakes.byteLength).toBeLessThan(100e6);
  for (const clock of [
    model.fall,
    model.drift,
    model.fallRange,
    model.driftRange,
    model.sway,
    model.spin,
  ]) {
    expect(clock).toBeGreaterThanOrEqual(0);
  }
});
