import type { JSX } from "@solidjs/web";
import { createEffect, omit, onCleanup } from "solid-js";
import { attach, type Attached, type SharedProps } from "./adapter.ts";
import type { SnowOptions } from "./core/index.ts";

export type { Snowfield } from "./core/index.ts";

export interface SnowProps extends SharedProps {
  class?: JSX.HTMLAttributes<HTMLDivElement>["class"];
  /** Set `position: "fixed"` to cover the window instead of the parent. */
  style?: JSX.CSSProperties | undefined;
}

/** Snow over the parent, which needs a `position` such as `relative`. */
export function Snow(props: SnowProps): JSX.Element {
  const options = omit(props, "class", "style", "onCreate");
  let host!: HTMLDivElement;
  let snow: Attached | undefined;

  createEffect(
    () =>
      // Solid only tracks what's read in this function, so call the density here,
      // and copy ranges, as one end of a range in a store can change by itself.
      Object.fromEntries(
        Object.entries(options).map(([name, value]) => [
          name,
          typeof value === "function" ? value(screen) : Array.isArray(value) ? [...value] : value,
        ]),
      ) as SnowOptions,
    (next) => {
      if (snow) snow.update(next);
      else snow = attach(host, next, props.onCreate);
    },
    // A server has no screen to work the density out from.
    { ssrSource: "client" },
  );
  onCleanup(() => snow?.destroy());

  return (
    <div
      ref={(element) => (host = element)}
      class={props.class}
      style={
        {
          position: "absolute",
          inset: 0,
          "pointer-events": "none",
          ...props.style,
        } as JSX.CSSProperties
      }
    />
  );
}
