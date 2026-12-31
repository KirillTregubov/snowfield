import { createElement, StrictMode } from "react";
import { createRoot, hydrateRoot } from "react-dom/client";
import { App } from "./app.jsx";

const root = document.querySelector("#app");
const app = createElement(StrictMode, null, createElement(App));
// Only the production build is prerendered.
if (root.firstElementChild) hydrateRoot(root, app);
else createRoot(root).render(app);
