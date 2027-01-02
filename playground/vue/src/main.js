import { createApp, createSSRApp } from "vue";
import App from "./app.vue";

const root = document.querySelector("#app");
// Only the production build is prerendered.
const create = root.firstElementChild ? createSSRApp : createApp;
create(App).mount(root);
