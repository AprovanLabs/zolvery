// Draws the transitions of compose/transitions.mjs. Each scene has `enter` and `leave`,
// { kind, over, roll, tail }. A layout moves its screen with pushed() and its headline with rolling().

/** Gets going at once and eases to a stop. */
const glide = (x) => { x = clamp(x); return 1 - (1 - x) ** 4 * (1 + 4 * x); };

/** Horizontal offset of a screen `w` wide, `t` seconds into scene `s`. By default it goes far enough to clear the stage, with a strip of background between two screens. */
function pushed(s, t, w, d = Math.max(w + S.w * 0.08, (S.w + w) / 2 + S.w * 0.06)) {
  if (s.enter?.kind === 'push' && t < s.enter.over) return d * (1 - glide(t / s.enter.over));
  if (s.leave?.kind === 'push' && t >= s.dur) return -d * glide((t - s.dur) / s.leave.over);
  return 0;
}

/** Splits a laid-out text element into one block per line and returns the blocks. */
function textLines(e) {
  const words = e.textContent.split(/\s+/).filter(Boolean);
  e.textContent = '';
  const spans = words.map((w, i) => { if (i) e.append(' '); return e.appendChild(txt('span', '', w)); });
  const rows = [];
  let top = null;
  for (const sp of spans) {
    if (top === null || Math.abs(sp.offsetTop - top) > 2) { rows.push([]); top = sp.offsetTop; }
    rows.at(-1).push(sp.textContent);
  }
  e.textContent = '';
  return rows.map((r) => e.appendChild(txt('span', 'roll-line', r.join(' '))));
}

const rollHeights = new Map();
/**
 * Rolls the lines of `e`, centered in `box`, in from below and out above. Two headlines that trade
 * places move together through a window as tall as the taller one, with `pad` pixels to spare.
 * With `own`, each headline keeps to its own height, for layouts that don't center headlines on one line.
 * Returns draw(t, before, after), where `before` and `after` are the scenes around `s`.
 */
function rolling(s, box, e, pad = 0, own = false) {
  const rows = textLines(e);
  const b = box.getBoundingClientRect(), r = e.getBoundingClientRect();
  const mid = (r.top + r.bottom) / 2 - b.top;
  rollHeights.set(s, r.height);
  const len = 0.44, lag = Math.min(0.06, 0.06 / Math.max(1, rows.length - 1));
  return (t, before, after) => {
    const leaving = t >= s.dur, kept = after?.head === s.head;
    box.style.visibility = leaving && (kept || !s.leave.roll) ? 'hidden' : '';
    const into = !leaving && s.enter?.roll && before?.head !== s.head && t < len + lag * (rows.length - 1);
    const away = leaving && s.leave.roll && !kept;
    if (!into && !away) { box.style.clipPath = ''; for (const row of rows) row.style.transform = ''; return; }
    const span = own ? r.height : Math.max(r.height, rollHeights.get(leaving ? after : before) ?? 0);
    const top = mid - span / 2 - pad, bottom = b.height - (mid + span / 2) - pad;
    box.style.clipPath = `inset(${top}px ${-pad}px ${bottom}px)`;
    const far = span + 3 * pad;
    rows.forEach((row, i) => {
      // Only arriving lines trail one another, which widens the gap behind the old headline.
      const a = glide((leaving ? t - s.dur : t - i * lag) / len);
      row.style.transform = `translateY(${leaving ? -far * a : far * (1 - a)}px)`;
    });
  };
}
