// A canvas drawn small, by halves. One step from 2000px to 300 reads four pixels in every forty-odd and skips the
// rest, so whether a fine star lands on one was luck: some went, some came out as a whole pixel. Halving reads them all.
export function shrink(canvas, width, height) {
  let from = canvas;
  for (;;) {
    const [w, h] = [
      Math.max(width, Math.ceil(from.width / 2)),
      Math.max(height, Math.ceil(from.height / 2))
    ];
    const to = document.createElement('canvas');
    to.width = w;
    to.height = h;
    to.getContext('2d').drawImage(from, 0, 0, w, h);
    // Given back at once: iOS counts these against the page
    from.width = 0;
    from.height = 0;
    if (w === width && h === height) return to;
    from = to;
  }
}
