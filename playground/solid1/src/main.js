import { createComponent } from "solid-js";
import { hydrate, render } from "solid-js/web";
import { App } from "./app.jsx";

const root = document.querySelector("#app");
// Only the production build is prerendered.
const start = root.firstElementChild ? hydrate : render;
start(() => createComponent(App, {}), root);
