import { hydrate, render } from "@solidjs/web";
import { createComponent } from "solid-js";
import { App } from "./app.jsx";

const root = document.querySelector("#app");
// Only the production build is prerendered.
const start = root.firstElementChild ? hydrate : render;
start(() => createComponent(App, {}), root);
