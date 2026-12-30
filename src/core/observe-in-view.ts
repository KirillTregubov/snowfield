/**
 * Report whether any of `element` can be seen, soon and when that changes. It
 * can't when scrolled away, cut off by a parent or hidden with `display: none`.
 */
export function observeInView(
  element: HTMLElement,
  onChange: (inView: boolean) => void,
): () => void {
  const observer = new IntersectionObserver(
    // Several changes can arrive at once, oldest first.
    (entries) => onChange(entries.pop()!.intersectionRatio > 0),
    // Just above 0, the default. When a parent collapses they still touch, which
    // isn't a change from 0, so it wouldn't be reported.
    { threshold: 1e-6 },
  );
  observer.observe(element);
  return () => observer.disconnect();
}
