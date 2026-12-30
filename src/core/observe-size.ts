/**
 * Report the host's size in CSS px and its pixel ratio, now and when they change.
 * This is its size in the layout, so a transform makes no difference. The ratio is
 * 0 while there is nothing to draw on, such as in a collapsed element.
 */
export function observeSize(
  host: HTMLElement,
  onSize: (width: number, height: number, dpr: number) => void,
): () => void {
  const measure = () => {
    // Unlike `clientWidth` it keeps fractions. Without a box it's not a number.
    const style = getComputedStyle(host);
    const width = parseFloat(style.width);
    const height = parseFloat(style.height);
    onSize(width, height, width && height && window.devicePixelRatio);
  };
  // First, so there is nothing to clean up if it throws.
  measure();
  const observer = new ResizeObserver(measure);
  observer.observe(host);
  // Moving to another screen or zooming can change the ratio, not the size.
  let query: MediaQueryList | undefined;
  const watchDpr = () => {
    query?.removeEventListener("change", onDpr);
    query = matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
    query.addEventListener("change", onDpr);
  };
  const onDpr = () => {
    watchDpr();
    measure();
  };
  watchDpr();
  return () => {
    observer.disconnect();
    query?.removeEventListener("change", onDpr);
  };
}
