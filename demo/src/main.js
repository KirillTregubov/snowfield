import Prism from "prismjs";
import { createSnow, defaultDensity } from "snowfield";
import { resolveSettings } from "../../src/core/settings.ts";
import { setMode } from "./frames.js";
import "./install.js";
import { deviceWantsLess, isSimulated, lessMotion, switchMotion } from "./less-motion.js";

// Prism only colors functions where they're called, not where they're imported,
// and leaves `document.body` plain.
Prism.languages.insertBefore("javascript", "keyword", {
  import: { pattern: /\b(?:createSnow|defaultDensity)\b/, alias: "function" },
  object: /\bdocument(?=\.)/,
  "property-access": { pattern: /(\.)body\b/, lookbehind: true },
});

const form = document.querySelector("form");
const notice = document.querySelector("#notice");
const code = document.querySelector("#code");

// Times the default, so it suits every screen. The slider moves in small steps
// at the low end and large ones at the high end, without a dead zone at 0.
const MAX_DENSITY = 30;
const CURVE = 5;
const toDensity = (position) => {
  const density = (MAX_DENSITY * Math.expm1(CURVE * position)) / Math.expm1(CURVE);
  // Two digits, and at most two decimals.
  return Number(Number(density.toPrecision(2)).toFixed(2));
};
const toPosition = (density) => Math.log1p((density / MAX_DENSITY) * Math.expm1(CURVE)) / CURVE;

// The library's own, so the two can't differ.
const { shape, size, speed, wind, sway, spin, opacity } = resolveSettings({}, screen);
const defaults = {
  shape,
  density: 1,
  size,
  speed,
  wind,
  sway,
  spin,
  opacity,
  // The library's white, as a color input needs it.
  color: "#ffffff",
  respectReducedMotion: true,
  // Matches the library's default: off in Safari.
  worker: !navigator.vendor.startsWith("Apple"),
};

const ranges = {
  density: { min: 0, max: 1, step: 0.01 },
  size: { min: 0.1, max: 5, step: 0.1 },
  speed: { min: 0, max: 5, step: 0.1 },
  wind: { min: -5, max: 5, step: 0.1 },
  sway: { min: 0, max: 5, step: 0.1 },
  spin: { min: 0, max: 5, step: 0.1 },
  opacity: { min: 0, max: 1, step: 0.05 },
};

/** What can be typed. The density slider holds a position instead. */
const limitsOf = (name) =>
  name === "density" ? { min: 0, max: MAX_DENSITY, step: 0.1 } : ranges[name];
const clamp = (name, value) => Math.min(Math.max(value, limitsOf(name).min), limitsOf(name).max);

/**
 * Always as many decimals, so the text doesn't jump while a slider moves. More only
 * when they were typed.
 */
const format = (name, value) => {
  const fixed = value.toFixed(name === "density" || name === "opacity" ? 2 : 1);
  return Number(fixed) === value ? fixed : String(value);
};

/** What takes a least and a most, and what to call them. */
const pairs = {
  size: ["Smallest size", "Largest size"],
  speed: ["Slowest speed", "Fastest speed"],
  wind: ["Least wind", "Most wind"],
};
const inOrder = (values) => [...values].sort((a, b) => a - b);
/** One decimal, like the slider's steps, so both fit next to it. */
const clampPair = (name, values) =>
  inOrder(values.map((value) => Number(clamp(name, value).toFixed(1))));

/** Shown as buttons to pick one from. */
const choices = { shape: ["flake", "dot"] };

/** Whether two values are the same. A pair is a list. */
const same = (a, b) => String(a) === String(b);

/** Each starts from the defaults. */
const presets = {
  Gentle: {
    density: 0.3,
    size: [0.7, 1.5],
    speed: [0.4, 0.8],
    wind: [0.1, 0.4],
    sway: 1.2,
    opacity: 0.7,
  },
  Default: {},
  Powder: {
    density: 2.5,
    shape: "dot",
    size: [0.4, 1.2],
    speed: [0.6, 1.5],
    wind: [0.4, 1],
    sway: 0.5,
    opacity: 0.8,
  },
  Blizzard: {
    density: 2.5,
    size: [0.5, 1.5],
    speed: [1.5, 4.5],
    wind: [4, 5],
    sway: 0.6,
    spin: 1.5,
    opacity: 0.75,
  },
  Giant: { density: 0.2, size: [3.6, 5], speed: [0.4, 0.8], wind: [0.5, 1.5], sway: 1 },
};

/** Shown instead of the option's own name. */
const labels = { respectReducedMotion: "Respect reduced motion", worker: "Use a worker" };

const inputs = {};
/** The exact values, which the sliders can only show to the nearest step. */
const numbers = {};

function createChoices(name) {
  const group = document.createElement("div");
  group.className = "choices";
  inputs[name] = choices[name].map((value) => {
    const label = document.createElement("label");
    const input = document.createElement("input");
    Object.assign(input, { type: "radio", name, value });
    label.append(input, value);
    group.append(label);
    return input;
  });
  return group;
}

/** Two sliders on one track. Each stops at the other. */
function createPair(name) {
  const sliders = pairs[name].map((label, index) => {
    const slider = document.createElement("input");
    slider.className = ["low", "high"][index];
    return Object.assign(slider, { type: "range", ariaLabel: label, ...ranges[name] });
  });
  const fields = pairs[name].map((label) => {
    const field = document.createElement("input");
    return Object.assign(field, { type: "number", ariaLabel: `${label} value`, ...ranges[name] });
  });
  const fill = (elements) => {
    for (const [index, element] of elements.entries()) {
      element.value = format(name, numbers[name][index]);
    }
  };
  for (const [index, slider] of sliders.entries()) {
    slider.addEventListener("input", () => {
      const [low, high] = sliders.map((each) => each.valueAsNumber);
      if (low > high) slider.value = numbers[name][1 - index];
      numbers[name] = sliders.map((each) => each.valueAsNumber);
      fill(fields);
    });
  }
  for (const field of fields) {
    field.addEventListener("focus", () => field.select());
    // Stops before the form hears it, so an unfinished number changes nothing.
    field.addEventListener("input", (event) => {
      const values = fields.map((each) => each.valueAsNumber);
      if (values.some(Number.isNaN)) return event.stopPropagation();
      numbers[name] = clampPair(name, values);
      fill(sliders);
    });
    // Leave what's typed alone until it's finished, even if it's on the wrong side.
    field.addEventListener("change", () => fill(fields));
  }

  const track = document.createElement("div");
  track.className = "range";
  track.append(...sliders);
  const both = document.createElement("div");
  both.className = "numbers";
  both.append(fields[0], "–", fields[1]);
  inputs[name] = {
    sliders,
    write(value) {
      numbers[name] = Array.isArray(value) ? value : [value, value];
      fill(sliders);
      fill(fields);
    },
  };
  return [track, both];
}

for (const [name, value] of Object.entries(defaults)) {
  // Only the name is the label. Around the whole row, it would pass hovering and
  // pressing anything in it on to the input.
  const row = document.createElement("div");
  row.className = "row";
  if (name in choices || name in pairs) {
    row.role = "group";
    row.ariaLabel = name;
    const title = document.createElement("span");
    title.textContent = name;
    row.append(title, ...(name in pairs ? createPair(name) : [createChoices(name)]));
    form.append(row);
    continue;
  }
  const label = document.createElement("label");
  label.htmlFor = name;
  label.textContent = labels[name] ?? name;
  const input = document.createElement("input");
  input.id = input.name = name;
  if (name in ranges) {
    // The limits come before any value, or they'd change it.
    Object.assign(input, { type: "range", ...ranges[name] });
  } else {
    input.type = typeof value === "boolean" ? "checkbox" : "color";
  }
  if (input.type === "checkbox") input.role = "switch";
  row.append(label, input);
  if (input.type === "color") {
    const output = document.createElement("output");
    output.append(document.createElement("code"));
    input.before(output);
  }
  if (name in ranges) {
    const number = document.createElement("input");
    Object.assign(number, { type: "number", ariaLabel: `${name} value`, ...limitsOf(name) });
    number.addEventListener("focus", () => number.select());
    // Stops before the form hears it, so an unfinished number changes nothing.
    number.addEventListener("input", (event) => {
      if (Number.isNaN(number.valueAsNumber)) return event.stopPropagation();
      setNumber(name, clamp(name, number.valueAsNumber));
    });
    // Leave what's typed alone until it's finished.
    number.addEventListener("change", () => (number.value = format(name, numbers[name])));
    input.addEventListener("input", () => {
      const { valueAsNumber } = input;
      numbers[name] = name === "density" ? toDensity(valueAsNumber) : valueAsNumber;
      number.value = format(name, numbers[name]);
    });
    row.append(number);
  }
  form.append(row);
  inputs[name] = input;
}

const simulate = document.createElement("button");
simulate.type = "button";
simulate.addEventListener("click", switchMotion);
inputs.respectReducedMotion.before(simulate);

// The presets reset the color too, but also everything else.
const resetColor = document.createElement("button");
resetColor.type = "button";
resetColor.textContent = "Reset";
resetColor.ariaLabel = "Reset color";
resetColor.addEventListener("click", () => {
  write("color", defaults.color);
  // The button is about to hide, which would lose the keyboard's place.
  inputs.color.focus();
  show();
  sync();
});
form.querySelector("output").before(resetColor);

const useWorker = document.querySelector("#use-worker");
useWorker.addEventListener("click", () => {
  inputs.worker.click();
  // The button is about to hide, which would lose the keyboard's place.
  document.querySelector("#freeze").focus();
});

function setNumber(name, value) {
  numbers[name] = value;
  inputs[name].value = name === "density" ? toPosition(value) : value;
}

function read(name) {
  if (name in choices) return inputs[name].find((input) => input.checked).value;
  if (name in pairs) {
    const [min, max] = numbers[name];
    return min === max ? min : [min, max];
  }
  if (name in ranges) return numbers[name];
  const input = inputs[name];
  if (input.type === "checkbox") return input.checked;
  return input.value;
}

function write(name, value) {
  if (name in choices) {
    for (const input of inputs[name]) input.checked = input.value === value;
    return;
  }
  if (name in pairs) return inputs[name].write(value);
  const input = inputs[name];
  if (name in ranges) {
    setNumber(name, value);
    input.nextElementSibling.value = format(name, value);
  } else if (input.type === "checkbox") input.checked = value;
  else input.value = value;
}

const readAll = () => Object.fromEntries(Object.keys(defaults).map((name) => [name, read(name)]));

let snow;
let drawnWith;
let shownMode;

async function sync() {
  const { worker, density, ...settings } = readAll();
  settings.density = (screen) => density * defaultDensity(screen);
  const reduced = lessMotion.matches && settings.respectReducedMotion;
  // Simulates whichever one the device isn't set to.
  simulate.textContent = deviceWantsLess() ? "Simulate off" : "Simulate on";
  simulate.ariaLabel = `${simulate.textContent} (${deviceWantsLess() ? "full" : "reduced"} motion)`;
  simulate.title = simulate.ariaLabel;
  simulate.ariaPressed = String(isSimulated());
  // It can't be changed while the snow is running.
  if (worker !== drawnWith) {
    snow?.destroy();
    snow = undefined;
  }
  if (snow) snow.update(settings);
  // `ready` settles only once. Wait until snow is wanted, so it settles on a renderer.
  else if (!reduced) {
    snow = createSnow(document.body, { ...settings, worker });
    drawnWith = worker;
  }

  const current = snow;
  await current?.ready;
  if (current !== snow) return;
  // Not what `ready` gave, which is only the first one.
  const mode = reduced || !current ? "none" : current.mode;
  shownMode = mode;
  setMode(mode);
  // Safari doesn't use one by default, so the snow would freeze with the page.
  useWorker.hidden = reduced || mode !== "page" || worker;
  // Whoever simulates it knows why the snow is gone.
  notice.hidden = reduced ? isSimulated() : mode !== "none";
  notice.textContent = reduced
    ? "Your device asks for less motion, so there's no snow. Press Simulate off to see it anyway."
    : "This browser can't draw the snow, because it has no WebGL2.";
}

// If the worker crashes the page takes over, or fails to, and nothing announces it.
setInterval(() => {
  if (snow && snow.mode !== shownMode) sync();
}, 1000);

// Only how the snow looks. A link shouldn't turn off someone's reduced motion.
const { respectReducedMotion: _, worker: __, ...look } = defaults;

/** The look in the address, without anything that isn't valid. */
function readAddress() {
  const found = {};
  for (const [name, value] of new URLSearchParams(location.search)) {
    if (!Object.keys(look).includes(name)) continue;
    if (name === "color" && /^[\da-f]{6}$/i.test(value)) found.color = `#${value.toLowerCase()}`;
    else if (choices[name]?.includes(value)) found[name] = value;
    else if (name in ranges) {
      const values = value.split("..").map((part) => (part.trim() === "" ? NaN : Number(part)));
      if (!values.every(Number.isFinite)) continue;
      // One number, or the least and the most.
      if (name in pairs && values.length <= 2)
        found[name] = clampPair(name, [values[0], values.at(-1)]);
      else if (values.length === 1) found[name] = clamp(name, values[0]);
    }
  }
  return found;
}

let saving;

/** Keeps the look in the address, so it can be reloaded and shared. */
function save() {
  clearTimeout(saving);
  // Browsers limit how often the address can change, so wait for a pause.
  saving = setTimeout(() => {
    const url = new URL(location.href);
    for (const name of Object.keys(look)) {
      const value = read(name);
      if (same(value, look[name])) url.searchParams.delete(name);
      else url.searchParams.set(name, [value].flat().join("..").replace("#", ""));
    }
    if (url.href !== location.href) history.replaceState(history.state, "", url);
  }, 250);
}

function show() {
  save();
  const values = readAll();
  form.querySelector("output code").textContent = values.color;
  resetColor.hidden = values.color === defaults.color;
  for (const input of Object.values(inputs)) {
    if (input.type !== "range") continue;
    const { min, max, valueAsNumber } = input;
    // Or screen readers would read the density slider's position.
    input.ariaValueText = String(values[input.name]);
    input.style.setProperty("--filled", `${((valueAsNumber - min) / (max - min)) * 100}%`);
  }

  for (const name of Object.keys(pairs)) {
    const [low, high] = inputs[name].sliders;
    // For screen readers, as each stops at the other. `min` and `max` would also
    // move the handles.
    low.ariaValueMax = high.value;
    high.ariaValueMin = low.value;
    for (const slider of [low, high]) {
      const { min, max, valueAsNumber, className } = slider;
      slider.parentElement.style.setProperty(`--${className}`, (valueAsNumber - min) / (max - min));
    }
  }

  const changed = Object.entries(values).filter(([name, value]) => !same(value, defaults[name]));
  const options = changed.map(([name, value]) =>
    name === "density"
      ? `  density: (screen) => ${value} * defaultDensity(screen),\n`
      : `  ${name}: ${JSON.stringify(value).replace(",", ", ")},\n`,
  );
  const imports = values.density === defaults.density ? "createSnow" : "createSnow, defaultDensity";
  const source = `import { ${imports} } from "snowfield";\n\ncreateSnow(document.body${
    options.length > 0 ? `, {\n${options.join("")}}` : ""
  });`;
  code.innerHTML = Prism.highlight(source, Prism.languages.javascript, "javascript");

  for (const button of document.querySelectorAll("#presets button")) {
    const preset = { ...defaults, ...presets[button.textContent] };
    button.ariaPressed = String(
      Object.keys(look).every((name) => same(preset[name], values[name])),
    );
  }
}

for (const [name, preset] of Object.entries(presets)) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = name;
  button.addEventListener("click", () => {
    // Presets are about the look, so they leave the other options alone.
    for (const [option, value] of Object.entries({ ...look, ...preset })) write(option, value);
    show();
    sync();
  });
  document.querySelector("#presets").append(button);
}

const announcement = document.querySelector("#announcement");

for (const button of document.querySelectorAll("[data-copy]")) {
  let reset;
  button.addEventListener("click", async () => {
    // Or copying again would announce nothing.
    announcement.textContent = "";
    try {
      // Unlike `textContent`, this leaves out line breaks that are only in the HTML.
      await navigator.clipboard.writeText(document.querySelector(button.dataset.copy).innerText);
      button.dataset.state = "copied";
      announcement.textContent = "Copied!";
    } catch {
      button.dataset.state = "failed";
      announcement.textContent = "Couldn't copy";
    }
    clearTimeout(reset);
    reset = setTimeout(() => {
      delete button.dataset.state;
      announcement.textContent = "";
    }, 1500);
  });
}

const root = document.documentElement;
const barName = document.querySelector("nav .name");
// Shows the name in the bar once less than 60% of the large one is below the bar.
let placed = false;
new IntersectionObserver(
  (entries) => {
    const { intersectionRatio, boundingClientRect, rootBounds } = entries.at(-1);
    // In a short window, the bottom can cut the large name off too.
    const isPast = intersectionRatio < 0.6 && boundingClientRect.top < rootBounds.top;
    root.classList.toggle("past-title", isPast);
    // The page can open partway down, where the name should already be there.
    if (!placed) for (const fade of barName.getAnimations()) fade.finish();
    placed = true;
  },
  {
    rootMargin: `-${document.querySelector("nav").offsetHeight}px 0px 0px`,
    threshold: [0, 0.6],
  },
).observe(document.querySelector("h1"));

// This is already the home page, so scroll up instead of loading it again.
barName.addEventListener("click", (event) => {
  // Leave opening it in a new tab or window to the browser.
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  scrollTo({ top: 0, behavior: lessMotion.matches ? "instant" : "smooth" });
});

// In Safari on iOS, the bottom bar and the space past the end of the page take the
// footer's color, while the top bar keeps the page's. These go after the body to
// stay above the snow, or Safari would look at the snow instead.
for (const edge of ["top", "bottom"]) {
  const barColor = document.createElement("div");
  barColor.className = `bar-color ${edge}`;
  barColor.setAttribute("aria-hidden", "true");
  root.append(barColor);
}
// Starts a little before the footer's text, around when the house clears the bar.
new IntersectionObserver(
  (entries) => root.classList.toggle("at-footer", entries.at(-1).isIntersecting),
  { rootMargin: "0px 0px 80px" },
).observe(document.querySelector("footer p"));

form.addEventListener("submit", (event) => event.preventDefault());
form.addEventListener("input", () => {
  show();
  sync();
});
lessMotion.addEventListener("change", sync);

for (const [name, value] of Object.entries({ ...defaults, ...readAddress() })) write(name, value);
show();
sync();
