<script>
  import { onMount } from "svelte";
  import { attach } from "./adapter.ts";

  /** @type {import("./svelte.ts").SnowProps} */
  let { class: className, style = "", onCreate, ...options } = $props();
  /** @type {HTMLDivElement} */
  let host;

  onMount(() => {
    const snow = attach(host, { ...options }, onCreate);
    // Tracks everything the core reads too, such as state in a density function.
    $effect(() => snow.update({ ...options }));
    return snow.destroy;
  });
</script>

<div
  bind:this={host}
  class={className}
  style="position: absolute; inset: 0; pointer-events: none; {style}"
></div>
