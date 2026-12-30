import { createSnow } from "snowfield";

const params = new URLSearchParams(location.search);
const host = document.querySelector("#snow");
const snow = createSnow(host, {
  // Dense and fast, so there is snow to see at once in a small box.
  density: 4000,
  speed: 10,
  ...JSON.parse(params.get("settings") ?? "{}"),
  worker: params.get("worker") === "default" ? undefined : params.get("worker") !== "false",
  workerUrl: params.get("workerUrl") ?? undefined,
});
window.snow = snow;
snow.ready.then((mode) => (host.dataset.mode = mode));
if (params.has("stop")) snow.destroy();
