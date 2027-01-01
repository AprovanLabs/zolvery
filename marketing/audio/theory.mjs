// Chords and voicings shared by written tracks and generated ones.
export const Q = { '': [0, 4, 7], m: [0, 3, 7], 7: [0, 4, 7, 10], m7: [0, 3, 7, 10], M7: [0, 4, 7, 11], 6: [0, 4, 7, 9], 9: [0, 4, 7, 10, 14], sus: [0, 5, 7], 5: [0, 7] };
export const near = (pc, lo) => lo + ((((pc - lo) % 12) + 12) % 12);
/** Stacks a chord's tones upward from `lo` until there are at least `k`. */
export const voice = ({ pc, iv }, lo, k = 4) => {
  const out = [...new Set(iv.map((i) => near((pc + i) % 12, lo)))].sort((a, b) => a - b);
  while (out.length < k) out.push(out[out.length - Math.min(iv.length, out.length)] + 12);
  return out;
};
