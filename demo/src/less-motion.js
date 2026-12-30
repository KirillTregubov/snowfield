// Stands in for the visitor's reduced motion setting, so the demo can switch it
// without a trip to the system settings. The library asks `matchMedia` too, so it
// can't tell the difference.
const QUERY = "(prefers-reduced-motion: reduce)";
const matchMedia = window.matchMedia.bind(window);
const device = matchMedia(QUERY);
// Kept, as the graph asks on every frame. In Chrome, asking the browser that often
// can stop it from announcing a change.
let deviceMatches = device.matches;
let simulated;

export const lessMotion = Object.defineProperty(new EventTarget(), "matches", {
  get: () => simulated ?? deviceMatches,
});
window.matchMedia = (query) => (query === QUERY ? lessMotion : matchMedia(query));

const changed = () => lessMotion.dispatchEvent(new Event("change"));
device.addEventListener("change", () => {
  deviceMatches = device.matches;
  simulated = undefined;
  changed();
});

/** What the device itself asks for. */
export const deviceWantsLess = () => deviceMatches;
export const isSimulated = () => simulated !== undefined;

/** Switch to the opposite of the current setting. */
export function switchMotion() {
  simulated = !lessMotion.matches;
  if (simulated === deviceMatches) simulated = undefined;
  changed();
}
