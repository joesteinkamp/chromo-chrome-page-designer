/** Put inner scroll areas of a snapshot back where they were. */
export function restoreScroll(doc: Document): void {
  doc.querySelectorAll<HTMLElement>("[data-pd-scroll]").forEach((el) => {
    const [x, y] = el.dataset.pdScroll!.split(",").map(Number);
    el.scrollLeft = x; el.scrollTop = y;
  });
}
