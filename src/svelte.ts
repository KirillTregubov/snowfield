import type { Component } from "svelte";
import type { SvelteHTMLElements } from "svelte/elements";
import type { SharedProps } from "./adapter.ts";
import SnowComponent from "./Snow.svelte";

export type { Snowfield } from "./core/index.ts";

export interface SnowProps extends SharedProps {
  class?: SvelteHTMLElements["div"]["class"];
  /** Set `position: fixed` to cover the window instead of the parent. */
  style?: string | undefined;
}

/** Snow over the parent, which needs a `position` such as `relative`. */
export const Snow: Component<SnowProps> = SnowComponent;
