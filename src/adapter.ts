import { createSnow, type Snowfield, type SnowOptions, type SnowSettings } from "./core/index.ts";

/**
 * What the component takes in every framework, besides a class and style.
 * `worker` and `workerUrl` are only read when it's created.
 */
export interface SharedProps extends SnowOptions {
  /**
   * Called with the snow each time it's created, for its state and methods. The
   * component updates it, and destroys it when removed.
   */
  onCreate?: ((snow: Snowfield) => void) | undefined;
}

export interface Attached {
  /** Takes all the settings. Those left out since last time get their defaults. */
  update(settings: SnowSettings): void;
  destroy(): void;
}

/** Snow for a component, which passes every setting it has each time. */
export function attach(
  host: HTMLElement,
  options: SnowOptions,
  onCreate: SharedProps["onCreate"],
): Attached {
  const snow = createSnow(host, options);
  let previous: SnowSettings = options;
  onCreate?.(snow);
  return {
    update(settings) {
      const removed = Object.fromEntries(Object.keys(previous).map((key) => [key, undefined]));
      previous = settings;
      snow.update({ ...removed, ...settings });
    },
    destroy: () => snow.destroy(),
  };
}
