<script>
  import { Snow } from "snowfield/svelte";
  import { onMount } from "svelte";
  import { onCreate, options as initial } from "./options.js";

  let options = $state.raw(initial);
  let density = $state(4000);
  let size = $state([0.5, 1]);
  onMount(() => {
    // The tests change the component from outside.
    window.setOptions = (next) => (options = next);
    window.setDensity = (next) => (density = next);
    window.setLargest = (next) => (size[1] = next);
  });
</script>

<div id="snow" style="position: relative; width: 200px; height: 100px; background: #000">
  {#if options}
    <Snow {size} {...options} density={() => density} class="flakes" {onCreate} />
  {/if}
</div>
