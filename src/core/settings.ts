export interface ScreenSize {
  width: number;
  height: number;
}

/** The least and the most that flakes vary between. */
type MinMax = readonly [min: number, max: number];

/** Everything that can change while the snow is falling. */
export interface SnowSettings {
  /**
   * Flakes per million CSS px², about half a 1920x1080 screen. A function gets
   * the size of the screen. Defaults to `defaultDensity`.
   */
  density?: number | ((screen: ScreenSize) => number) | undefined;
  /** Draws snowflakes, or plain round dots at half their width. Defaults to "flake". */
  shape?: "flake" | "dot" | undefined;
  /** Any CSS colour except variables and `currentColor`. Defaults to white. */
  color?: string | undefined;
  /** From 0 to 1. Defaults to 1, where flakes still vary a little. */
  opacity?: number | undefined;
  /**
   * Multiplies the size of the flakes, which are 8 to 12px wide at 1. `[min, max]`
   * multiplies the smallest by `min` and the largest by `max`. Defaults to
   * `[0.5, 1]`, which is about 4 to 12px.
   */
  size?: number | MinMax | undefined;
  /**
   * Multiplies how fast they fall. `[min, max]` multiplies the smallest by `min`
   * and the largest by `max`. Defaults to `[0.8, 1.6]`.
   */
  speed?: number | MinMax | undefined;
  /**
   * Multiplies how fast they drift sideways. Negative blows to the left. With
   * `[min, max]` each flake gets its own, so `[-1, 1]` blows both ways. Defaults to
   * `[0.6, 1.6]`.
   */
  wind?: number | MinMax | undefined;
  /** Multiplies how far they swing from side to side. Defaults to 0.6. */
  sway?: number | undefined;
  /** Multiplies how fast they turn. Defaults to 0.6. Has no visible effect on dots. */
  spin?: number | undefined;
  /** Maximum number of device pixels per CSS pixel. Defaults to 3. */
  maxPixelRatio?: number | undefined;
  /** Show no snow to people who ask for less motion. Defaults to true. */
  respectReducedMotion?: boolean | undefined;
  /**
   * Fades the snow out and pauses it, like `hide`. Setting it back is like `show`.
   * Only a change counts, so passing the same again doesn't undo those.
   */
  hidden?: boolean | undefined;
}

/** What the engine draws with: every setting, checked and worked out. */
export interface ResolvedSettings {
  density: number;
  shape: "flake" | "dot";
  color: string;
  opacity: number;
  size: MinMax;
  speed: MinMax;
  wind: MinMax;
  sway: number;
  spin: number;
  maxPixelRatio: number;
}

/** Density on a phone, and the most on any screen. */
const PHONE_DENSITY = 540;
const PHONE_AREA = 390 * 844;

/**
 * Flakes are the same size on every screen, so an even density gets busier as
 * screens grow. Their number grows with the square root of the area instead:
 * four times the screen has twice the flakes.
 */
export function defaultDensity(screen: ScreenSize): number {
  const area = Math.max(screen.width * screen.height, PHONE_AREA);
  return Math.round(PHONE_DENSITY * Math.sqrt(PHONE_AREA / area));
}

/** Upper limits, so extreme settings can't run out of memory. */
const MAX_DENSITY = 20_000;
const MAX_SIZE_SCALE = 50;
const MAX_SWAY_SCALE = 20;
/** For speed, wind and spin. The clocks must stay finite. */
const MAX_RATE = 1000;

/** `value` if it's a usable number in this range, otherwise the nearest one. */
const between = (min: number, max: number, value: number) =>
  Math.min(value > min ? value : min, max);

/** Both ends within limits and in order. A single number is both. */
function range(min: number, max: number, value: number | MinMax): MinMax {
  const [first, last = first] = Array.isArray(value) ? value : [value];
  const ends = [first, last].map((end) => between(min, max, end || 0));
  return [Math.min(...ends), Math.max(...ends)];
}

/**
 * Takes the screen, not the viewport, so a resize never adds or removes flakes.
 */
export function resolveSettings(
  {
    density = defaultDensity,
    shape = "flake",
    color = "#fff",
    opacity = 1,
    size = [0.5, 1],
    speed = [0.8, 1.6],
    wind = [0.6, 1.6],
    sway = 0.6,
    spin = 0.6,
    maxPixelRatio = 3,
  }: SnowSettings,
  screen: ScreenSize,
): ResolvedSettings {
  return {
    density: between(
      0,
      MAX_DENSITY,
      typeof density === "function"
        ? density({ width: screen.width, height: screen.height })
        : density,
    ),
    shape,
    color,
    opacity: between(0, 1, opacity),
    size: range(0.05, MAX_SIZE_SCALE, size),
    speed: range(0, MAX_RATE, speed),
    wind: range(-MAX_RATE, MAX_RATE, wind),
    sway: between(0, MAX_SWAY_SCALE, sway),
    spin: between(-MAX_RATE, MAX_RATE, spin || 0),
    maxPixelRatio: between(0.5, Infinity, maxPixelRatio),
  };
}

export const sameSettings = (a: ResolvedSettings, b: ResolvedSettings): boolean =>
  (Object.keys(a) as (keyof ResolvedSettings)[]).every(
    // As text, as every range is a new array.
    (key) => String(a[key]) === String(b[key]),
  );
