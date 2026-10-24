/**
 * Observe paragraph containers first. Observing every off-screen sentence forces
 * layout inside content-visibility sections and defeats rendering virtualization.
 */
export function observeReadingPosition(
  root: HTMLElement,
  granularity: "sentence" | "paragraph",
  onPosition: (index: number) => void,
) {
  if (!("IntersectionObserver" in window)) return () => {};
  const visible = new Map<Element, IntersectionObserverEntry>();
  const units = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting) visible.set(entry.target, entry);
        else visible.delete(entry.target);
      }
      const nearest = [...visible.values()].sort(
        (a, b) =>
          Math.abs(a.boundingClientRect.top - 180) -
          Math.abs(b.boundingClientRect.top - 180),
      )[0];
      if (nearest) {
        const element = nearest.target as HTMLElement;
        onPosition(
          Number(
            granularity === "paragraph"
              ? element.dataset.readerParagraph
              : element.dataset.focusIndex,
          ),
        );
      }
    },
    { rootMargin: "-160px 0px -45% 0px", threshold: [0, 0.15, 0.5, 1] },
  );
  if (granularity === "paragraph") {
    root
      .querySelectorAll("[data-reader-paragraph]")
      .forEach((element) => units.observe(element));
    return () => units.disconnect();
  }
  const nearby = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        entry.target
          .querySelectorAll("[data-focus-index]")
          .forEach((element) => {
            if (entry.isIntersecting) units.observe(element);
            else {
              units.unobserve(element);
              visible.delete(element);
            }
          });
      }
    },
    { rootMargin: "500px 0px" },
  );
  root
    .querySelectorAll("[data-reader-paragraph]")
    .forEach((element) => nearby.observe(element));
  return () => {
    nearby.disconnect();
    units.disconnect();
  };
}
