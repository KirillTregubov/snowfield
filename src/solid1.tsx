import { createEffect, type JSX, onCleanup, onMount, splitProps } from "solid-js";
import { attach, type SharedProps } from "./adapter.ts";

export type { Snowfield } from "./core/index.ts";

export interface SnowProps extends SharedProps {
  class?: string | undefined;
  /** Set `position: "fixed"` to cover the window instead of the parent. */
  style?: JSX.CSSProperties | undefined;
}

/** Snow over the parent, which needs a `position` such as `relative`. */
export function Snow(props: SnowProps): JSX.Element {
  const [, options] = splitProps(props, ["class", "style", "onCreate"]);
  let host!: HTMLDivElement;

  onMount(() => {
    const snow = attach(host, { ...options }, props.onCreate);
    onCleanup(snow.destroy);
    // Tracks everything the core reads too, such as signals in a density function.
    createEffect(() => snow.update({ ...options }));
  });

  return (
    <div
      ref={(element) => (host = element)}
      class={props.class}
      style={{ position: "absolute", inset: 0, "pointer-events": "none", ...props.style }}
    />
  );
}
