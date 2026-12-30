import type { ResolvedSettings } from "./settings.ts";

/** Snow being drawn, by a worker or by the page. */
export interface View {
  /** Resolves once it can draw, and rejects if it can't. Also settles when destroyed. */
  ready: Promise<void>;
  update(settings: ResolvedSettings): void;
  destroy(): void;
}
