const server = typeof window === "undefined";
const params = new URLSearchParams(server ? "" : location.search);

export const options = {
  // Fast, so there is snow to see at once. The density is in the component.
  speed: 10,
  ...JSON.parse(params.get("settings") ?? "{}"),
  worker: params.get("worker") !== "false",
  workerUrl: params.get("workerUrl") ?? undefined,
};

export function onCreate(snow) {
  window.snow = snow;
  snow.ready.then((mode) => {
    // Strict Mode in React creates the snow twice.
    if (window.snow === snow) document.querySelector("#snow").dataset.mode = mode;
  });
  if (params.has("stop")) snow.destroy();
}
