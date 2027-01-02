<script setup>
import { Snow } from "snowfield/vue";
import { computed, onMounted, reactive, shallowRef } from "vue";
import { onCreate, options as initial } from "./options.js";

const options = shallowRef(initial);
const density = shallowRef(4000);
const size = reactive([0.5, 1]);
// As written in a template: `worker-url="..."`, and `worker` without a value for true.
const attributes = computed(() =>
  Object.fromEntries(
    Object.entries(options.value).map(([name, value]) => [
      name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`),
      value === true ? "" : value,
    ]),
  ),
);
// Vue merges this with `@create` below, as when a wrapper passes its own on.
const listeners = { onCreate() {} };
onMounted(() => {
  // The tests change the component from outside.
  window.setOptions = (next) => (options.value = next);
  window.setDensity = (next) => (density.value = next);
  window.setLargest = (next) => (size[1] = next);
});
</script>

<template>
  <div id="snow" style="position: relative; width: 200px; height: 100px; background: #000">
    <Snow
      v-if="options"
      :size="size"
      v-bind="{ ...attributes, ...listeners }"
      :density="() => density"
      class="flakes"
      @create="onCreate"
    />
  </div>
</template>
