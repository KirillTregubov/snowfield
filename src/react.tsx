/** @jsxImportSource react */
"use client";

import { type CSSProperties, type ReactElement, useEffect, useRef } from "react";
import { attach, type Attached, type SharedProps } from "./adapter.ts";

export type { Snowfield } from "./core/index.ts";

export interface SnowProps extends SharedProps {
  className?: string | undefined;
  /** Set `position: "fixed"` to cover the window instead of the parent. */
  style?: CSSProperties | undefined;
}

/** Snow over the parent, which needs a `position` such as `relative`. */
export function Snow({ className, style, onCreate, ...options }: SnowProps): ReactElement {
  const host = useRef<HTMLDivElement>(null);
  const snow = useRef<Attached>(null);
  const latest = useRef({ options, onCreate });

  // After every render, as the core ignores settings that haven't changed.
  useEffect(() => {
    latest.current = { options, onCreate };
    snow.current?.update(options);
  });

  useEffect(() => {
    const { options: initial, onCreate: created } = latest.current;
    const attached = attach(host.current!, initial, created);
    snow.current = attached;
    return () => {
      snow.current = null;
      attached.destroy();
    };
  }, []);

  return (
    <div
      ref={host}
      className={className}
      style={{ position: "absolute", inset: 0, pointerEvents: "none", ...style }}
    />
  );
}
