import {
  camelize,
  type ComponentPublicInstance,
  defineComponent,
  h,
  type HTMLAttributes,
  onBeforeUnmount,
  onMounted,
  onUpdated,
  shallowRef,
  watchEffect,
} from "vue";
import { attach, type SharedProps } from "./adapter.ts";
import type { SnowOptions } from "./core/index.ts";

export type { Snowfield } from "./core/index.ts";

export interface SnowProps extends SharedProps {
  class?: HTMLAttributes["class"];
  /** Set `position: "fixed"` to cover the window instead of the parent. */
  style?: HTMLAttributes["style"];
}

/**
 * Props that aren't declared, so new settings need no change here. Vue leaves
 * their names as written, and gives `<Snow worker />` an empty string.
 */
function toOptions(attrs: Record<string, unknown>): SnowOptions {
  const { class: _class, style: _style, ...options } = attrs;
  return Object.fromEntries(
    Object.entries(options).map(([name, value]) => [camelize(name), value === "" ? true : value]),
  );
}

/** Snow over the parent, which needs a `position` such as `relative`. */
export const Snow: new () => ComponentPublicInstance<SnowProps> = /* @__PURE__ */ defineComponent({
  name: "Snow",
  inheritAttrs: false,
  // Declared, as Vue passes an array when there are two listeners.
  emits: ["create"],
  setup(_, { attrs, emit }) {
    const host = shallowRef<HTMLElement>();
    const props = shallowRef(toOptions(attrs));

    onMounted(() => {
      const snow = attach(host.value!, props.value, (created) => emit("create", created));
      onBeforeUnmount(snow.destroy);
      // Tracks everything the core reads too, such as refs in a density function.
      watchEffect(() => snow.update(props.value));
    });
    // Vue can't watch attributes, but calls this when one changes.
    onUpdated(() => {
      props.value = toOptions(attrs);
    });

    return () =>
      h("div", {
        ref: host,
        class: attrs.class,
        style: [
          // A string, as older Vue leaves the number 0 out of server HTML.
          { position: "absolute", inset: "0", pointerEvents: "none" },
          attrs.style as SnowProps["style"],
        ],
      });
  },
}) as unknown as new () => ComponentPublicInstance<SnowProps>;
