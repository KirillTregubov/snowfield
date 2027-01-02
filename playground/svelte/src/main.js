import { hydrate, mount } from "svelte";
import App from "./app.svelte";

const target = document.querySelector("#app");
// Only the production build is prerendered.
const start = target.firstElementChild ? hydrate : mount;
start(App, { target });
