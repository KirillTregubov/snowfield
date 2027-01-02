# snowfield

![Snow falling over a cabin in the hills](https://raw.githubusercontent.com/KirillTregubov/snowfield/main/demo/public/preview.gif)

**[Try the demo](https://snowfield.kirilltregubov.com)**

Falling snow for any website, with components for React, Vue, Svelte and Solid. It's drawn with WebGL2 in a web worker, so a busy page doesn't make it stutter. [Safari](#browser-support) draws it on the page instead.

6.5 KB gzipped · no dependencies · clicks pass through · hidden from screen readers · pauses out of view · respects `prefers-reduced-motion`

## Install

```sh
npm install snowfield
```

## Usage

Using React, Vue, Svelte or Solid? There's a [component](#frameworks) for each.

Call `createSnow` with the element to show snow on. Use `document.body` for the whole window.

```ts
import { createSnow } from "snowfield";

const snow = createSnow(document.body, { opacity: 0.6 });
```

To change or remove it later:

```ts
snow.update({ wind: -2 }); // blow to the left
snow.update({ wind: undefined }); // reset to default
snow.destroy(); // remove it
```

To fade the snow out and back in, such as from a button:

```ts
button.addEventListener("click", () => {
  if (snow.hidden) snow.show();
  else snow.hide();
});
```

To show it only in winter, and not download it the rest of the year:

```ts
const winter = [11, 0, 1]; // December to February, as months start at 0
if (winter.includes(new Date().getMonth())) {
  const { createSnow } = await import("snowfield");
  createSnow(document.body);
}
```

### Placement

The snow covers the element you pass to `createSnow`.

**Over the whole window:** pass `document.body`. The snow is above everything else, and stays in place as the page scrolls.

**Inside an element:** give it a `position`, such as `relative`. The snow is clipped to it, so it doesn't need `overflow: hidden`.

```html
<div id="snow" style="position: relative">Your content</div>
```

```ts
const element = document.getElementById("snow");
if (element) createSnow(element);
```

**Behind your content:** pass an empty element that fills the window. Set the page's background on `html`, because one on `body` or a wrapper can cover the snow.

```html
<div id="snow" style="position: fixed; inset: 0; z-index: -1"></div>
```

**On top of your content:** the same, but with `pointer-events: none`, or the element would block clicks on the page.

```html
<div id="snow" style="position: fixed; inset: 0; z-index: 10; pointer-events: none"></div>
```

## Frameworks

Each framework has a `Snow` component that takes the same [options](#createsnowelement-options) as props. You can change any of them later except `worker` and `workerUrl`.

Server rendering works too. The server sends an empty `<div>`, and the snow starts in the browser.

### React

Works with React 18 and 19.

```jsx
import { Snow } from "snowfield/react";

<Snow style={{ position: "fixed" }} opacity={0.6} />;
```

### Vue

Works with Vue 3.2.25 and up.

```vue
<script setup>
import { Snow } from "snowfield/vue";
</script>

<template>
  <Snow style="position: fixed" :opacity="0.6" />
</template>
```

### Svelte

Works with Svelte 5.

```svelte
<script>
  import { Snow } from "snowfield/svelte";
</script>

<Snow style="position: fixed" opacity={0.6} />
```

### Solid

Works with Solid 2. For Solid 1.7.2 and up, import from `snowfield/solid1` instead.

```jsx
import { Snow } from "snowfield/solid";

<Snow style={{ position: "fixed" }} opacity={0.6} />;
```

### Placing the component

The examples from here on are for React, but every framework has the same props. Clicks always go through the component to what's underneath.

**Over the whole window:** use `position: fixed`, as in the examples above. If something on the page covers the snow, add a `z-index`.

**Inside an element:** put `<Snow>` in it without a `style`, and give the element a `position`, such as `relative`.

```jsx
<div style={{ position: "relative" }}>
  Your content
  <Snow />
</div>
```

**Behind your content:** add a `z-index` of `-1`. Set the page's background on `html`, because one on `body` or a wrapper can cover the snow.

```jsx
<Snow style={{ position: "fixed", zIndex: -1 }} />
```

### Hiding the snow

If you remove the component, the snow disappears at once. To fade it out instead, use `hidden`:

```jsx
<Snow hidden={!snowing} />
```

### Using the snow object

Use `onCreate` to get the snow object, such as to know when it has started. In Vue, it's `@create`.

```jsx
<Snow onCreate={async (snow) => console.log(await snow.ready)} />
```

It's the same object that `createSnow` [returns](#createsnowelement-options), so you can also call `hide()` and `show()`. Leave `update()` and `destroy()` to the component.

Its type is `Snowfield`:

```ts
import type { Snowfield } from "snowfield/react";
```

## Reference

### `createSnow(element, options?)`

Shows snow on `element`. See [Placement](#placement) for which one to pass.

You can pass any of these options:

| Option                 | Default                   | Description                                               |
| ---------------------- | ------------------------- | --------------------------------------------------------- |
| `density`              | `defaultDensity`          | Flakes per million px². See [Density](#density)           |
| `shape`                | `"flake"`                 | `"flake"` for snowflakes or `"dot"` for plain round dots  |
| `color`                | `"#fff"`                  | Any CSS colour except variables and `currentColor`        |
| `opacity`              | `1`                       | From 0 to 1                                               |
| `size`                 | `[0.5, 1]`                | How large the flakes are. See [Ranges](#ranges)           |
| `speed`                | `[0.8, 1.6]`              | How fast the snow falls                                   |
| `wind`                 | `[0.6, 1.6]`              | How fast it drifts sideways. Negative blows to the left   |
| `sway`                 | `0.6`                     | How far flakes swing from side to side                    |
| `spin`                 | `0.6`                     | How fast flakes turn. Has no visible effect on dots       |
| `maxPixelRatio`        | `3`                       | Caps rendering resolution. Lower values reduce GPU work   |
| `respectReducedMotion` | `true`                    | No snow for people who ask for less motion                |
| `hidden`               | `false`                   | Fades the snow out and pauses it, like `hide()`           |
| `worker`               | `true`, `false` in Safari | Draw in a worker. See [Browser support](#browser-support) |
| `workerUrl`            | —                         | See [Hosting the worker](#hosting-the-worker-yourself)    |

`size`, `speed`, `wind`, `sway` and `spin` are multipliers, so `2` is twice as much as `1`. Set `wind`, `sway` or `spin` to `0` to turn it off.

`createSnow` returns:

- **`update(options)`** lets you change any option except `worker` and `workerUrl`. Set one to `undefined` to go back to its default.
- **`hide()`** fades the snow out and pauses it, and **`show()`** fades it back in. `show()` still respects reduced motion.

  To remove the snow after it fades: `if (await snow.hide()) snow.destroy();`

  The `hidden` option does the same, but only when its value changes. It's `false` by default, so to bring the snow back after `hide()`, call `show()`.

- **`hidden`** tells you if you've hidden the snow.
- **`mode`** is what's drawing the snow right now: `"worker"`, `"page"`, or `"none"` if there's no snow or it's still loading. This can change while the page is open.
- **`ready`** resolves to the `mode` once the snow has started. You get `"none"` if it can't start, starts hidden, or the visitor prefers reduced motion.
- **`destroy()`** stops the snow and removes it from the page.

### Ranges

`size`, `speed` and `wind` take a number, or `[min, max]` to vary more from flake to flake:

```ts
createSnow(element, { shape: "dot", size: [0.25, 1], speed: [0.5, 2], wind: [-1, 1] });
```

- **`size`** multiplies the smallest flakes by `min` and the largest by `max`. At `1` they are 8 to 12px wide, so the default is about 4 to 12px. Dots are half as wide, as they look heavier.
- **`speed`** does the same, so the largest flakes fall fastest, as if they were closer.
- **`wind`** is random for each flake. Go from negative to positive to blow both ways.

### Density

The number of flakes grows with the square root of the screen's area, so bigger screens get more snow without looking busy. Four times the area gets twice the flakes. This default is exported as `defaultDensity`, so you can adjust it. For example, for lighter snow on a page with a lot of text:

```ts
import { createSnow, defaultDensity } from "snowfield";

createSnow(element, { density: (screen) => 0.3 * defaultDensity(screen) });
```

Here `screen` is the screen size in CSS pixels, as `{ width, height }`. You can also pass a number to use the same density on every screen. For reference, the default is 540 on a phone (about 180 flakes in view) and 215 on a 1080p screen (about 450).

### Behaviour

- Snow starts above the top edge and falls into view, so the page is empty for a moment.
- Flakes match your screen's pixel density (up to `maxPixelRatio`), and resizing the window doesn't stretch them or restart the animation.
- In a worker, the canvas is at least as large as the screen, so that resizing is smooth. For snow in a small element, setting `worker` to `false` uses less memory, but the snow can stutter while the page is busy.
- The snow pauses in a hidden tab, when scrolled out of view, and in an element that's collapsed or has `display: none`. It can't tell when you use `opacity: 0` or `visibility: hidden`, so call `hide()` for those.
- The snow fades out if a visitor turns on reduced motion, and back in if they turn it off.
- You can import `snowfield` on a server, but only call `createSnow` in the browser.

## Browser support

Supports Chrome and Edge 87+, Firefox 90+ and Safari 15+. Without WebGL2 there's no snow, and the page is left untouched.

If a worker can't be used, the page draws the snow instead. It looks the same, but can stutter while the page is busy.

Safari, and every browser on iOS, draws on the page by default. Safari doesn't sync a worker's frames with the screen, so the snow would stutter even when the page isn't busy. Set `worker` to `true` to use one anyway, or to `false` to draw on the page in every browser.

The package is ESM only. `require()` needs Node 20.19+ or 22.12+.

Parcel 2 ignores `exports` in packages by default. `snowfield` itself works anyway, but framework imports such as `snowfield/react` need this in your app's `package.json`:

```json
{ "@parcel/resolver-default": { "packageExports": true } }
```

## Hosting the worker yourself

Vite, Next.js, webpack and other common bundlers need no setup. You only need this if your files load from another domain, such as a CDN, and your security policy only allows workers from your own site (`worker-src 'self'`). Without it, the snow still works, but it's drawn on the page.

Copy the worker to a folder served from your own domain, such as `public` in Vite or Next.js. Do it in your build, so it stays up to date:

```sh
cp node_modules/snowfield/dist/worker.js public/snowfield-worker.js
```

```ts
createSnow(element, { workerUrl: "/snowfield-worker.js" });
```

Importing the file doesn't work here, because your build tool would load it from the CDN too. If the file is missing or outdated, snowfield falls back to the bundled worker. If that's blocked too, it draws on the page.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)
