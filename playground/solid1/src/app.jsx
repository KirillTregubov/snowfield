import { Snow } from "snowfield/solid1";
import { createSignal, onMount, Show } from "solid-js";
import { createStore } from "solid-js/store";
import { onCreate, options as initial } from "./options.js";

export function App() {
  const [options, setOptions] = createSignal(initial);
  const [density, setDensity] = createSignal(4000);
  const [size, setSize] = createStore([0.5, 1]);
  onMount(() => {
    // The tests change the component from outside.
    window.setOptions = (next) => void setOptions(next);
    window.setDensity = (next) => void setDensity(next);
    window.setLargest = (next) => setSize(1, next);
  });
  return (
    <div id="snow" style="position: relative; width: 200px; height: 100px; background: #000">
      <Show when={options()}>
        <Snow
          size={size}
          {...options()}
          density={() => density()}
          class="flakes"
          onCreate={onCreate}
        />
      </Show>
    </div>
  );
}
