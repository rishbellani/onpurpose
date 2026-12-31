// Shared with the desktop editor, which draws the same phrases in its preview.
/** Break long lines into short on-screen phrases, sharing the time by length. */
export function phrases(list, maxWords) {
  return list.flatMap((c) => {
    const words = c.t.split(/\s+/);
    const n = Math.ceil(words.length / maxWords);
    const step = (c.e - c.s) / words.length;
    return Array.from({ length: n }, (_, i) => {
      const part = words.slice(i * maxWords, (i + 1) * maxWords);
      const s = c.s + i * maxWords * step;
      return { s, e: s + part.length * step, t: part.join(' ') };
    });
  });
}
