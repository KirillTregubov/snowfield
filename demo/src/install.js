import { lessMotion } from "./less-motion.js";

const list = document.querySelector(".install [role=tablist]");
const panel = document.querySelector("#install-panel");
const [name, rest] = document.querySelectorAll("#install span");
const tabs = [...list.children];
const selected = () => tabs.find((tab) => tab.ariaSelected === "true");

/** Puts the background behind the selected tab. */
function place() {
  const { offsetLeft, offsetWidth } = selected();
  list.style.setProperty("--left", `${offsetLeft}px`);
  list.style.setProperty("--right", `${list.clientWidth - offsetLeft - offsetWidth}px`);
}

/** Centers a tab, as far as the list scrolls, so the ones next to it show too. */
function reveal({ offsetLeft, offsetWidth }) {
  list.scrollTo({
    left: offsetLeft - (list.clientWidth - offsetWidth) / 2,
    behavior: lessMotion.matches ? "instant" : "smooth",
  });
}

function select(tab) {
  list.dataset.moving = tabs.indexOf(tab) < tabs.indexOf(selected()) ? "left" : "right";
  for (const other of tabs) {
    other.ariaSelected = String(other === tab);
    // The arrow keys move between tabs, so Tab goes on to the command.
    other.tabIndex = other === tab ? 0 : -1;
  }
  panel.setAttribute("aria-labelledby", tab.id);
  const [program, ...args] = tab.dataset.command.split(" ");
  name.textContent = program;
  rest.textContent = args.join(" ");
  place();
  reveal(tab);
}

list.addEventListener("click", ({ target }) => {
  const tab = target.closest("[role=tab]");
  if (tab) select(tab);
});
list.addEventListener("keydown", (event) => {
  const index = tabs.indexOf(selected());
  const next = {
    ArrowLeft: tabs.at(index - 1),
    ArrowRight: tabs[(index + 1) % tabs.length],
    Home: tabs[0],
    End: tabs.at(-1),
  }[event.key];
  if (!next) return;
  event.preventDefault();
  // Focusing would jump to it.
  next.focus({ preventScroll: true });
  select(next);
});

list.dataset.moving = "right";
// The tabs change size once the font loads.
const observer = new ResizeObserver(place);
for (const element of [list, ...tabs]) observer.observe(element);
