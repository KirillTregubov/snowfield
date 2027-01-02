// Puts the HTML from the server build in the page, for the browser to hydrate.
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { render } from "./dist/server/entry-server.js";

const { head = "", body } = await render();
const page = readFileSync("dist/index.html", "utf8");
writeFileSync(
  "dist/index.html",
  page.replace("</head>", () => `${head}</head>`).replace("<!--app-->", () => body),
);
rmSync("dist/server", { recursive: true });
