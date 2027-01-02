import { generateHydrationScript, renderToString } from "@solidjs/web";
import { createComponent } from "solid-js";
import { App } from "./app.jsx";

export const render = () => ({
  head: generateHydrationScript(),
  body: renderToString(() => createComponent(App, {})),
});
