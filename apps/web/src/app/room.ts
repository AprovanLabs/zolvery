// Measures the height a game frame may fill without scrolling the page.

const px = (v: string) => Number.parseFloat(v) || 0;

/** Height a sibling takes in the flow, margins included. */
function taken(el: Element) {
  const s = getComputedStyle(el);
  if (s.display === 'none' || s.position === 'absolute' || s.position === 'fixed') return 0;
  // A part that opens for a moment keeps one height as far as the game knows.
  const kept = el.getAttribute('data-room-keep');
  if (kept) return px(kept);
  return (el as HTMLElement).offsetHeight + px(s.marginTop) + px(s.marginBottom);
}

/**
 * The height left for `frame` inside the box marked `data-room` around it.
 * It depends on what surrounds the frame and never on the frame itself.
 * Inside the frame's own branch of that box, only parts marked `data-room-beside` count.
 * Without such a box, a frame gets most of the window.
 */
export function roomAround(frame: HTMLElement): number {
  const box = frame.parentElement?.closest<HTMLElement>('[data-room]');
  const view = window.innerHeight;
  if (!frame.getClientRects().length) return 0;
  if (!box) return Math.round(Math.min(900, Math.max(480, view * 0.75)));
  const s = getComputedStyle(box);
  const gap = px(s.rowGap);
  let used = px(s.paddingTop) + px(s.paddingBottom);
  let child: Element = frame;
  while (child.parentElement && child.parentElement !== box) {
    for (const other of child.parentElement.children)
      if (other.hasAttribute('data-room-beside')) used += taken(other);
    child = child.parentElement;
  }
  for (const other of box.children) {
    if (other === child) continue;
    const h = taken(other);
    if (h > 0) used += h + gap;
  }
  let tall = box.clientHeight;
  if (!/auto|scroll/.test(s.overflowY)) {
    tall = view - (box.getBoundingClientRect().top + window.scrollY);
    for (let next = box.nextElementSibling; next; next = next.nextElementSibling)
      if (next.hasAttribute('data-room-below')) tall -= taken(next);
  }
  return Math.max(0, Math.floor(tall - used) - 1);
}

const tall = () => window.innerHeight > window.innerWidth;

/**
 * Calls `tell` with the room around `frame`, and again when it changes.
 * `turned` hears when the window changes between taller and wider.
 */
export function watchRoom(
  frame: HTMLElement,
  tell: (room: number) => void,
  turned?: (portrait: boolean) => void,
  upright: () => boolean = tall,
) {
  let last = 0;
  let portrait = upright();
  let wide = window.innerWidth;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const touch = matchMedia('(pointer: coarse)').matches;
  const read = () => {
    const now = roomAround(frame);
    if (!now) return last;
    const same = window.innerWidth === wide;
    // A phone's keyboard or address bar shouldn't resize the game under a finger.
    if (last && same && (Math.abs(now - last) < 4 || (touch && last - now > 150))) return last;
    wide = window.innerWidth;
    last = now;
    return now;
  };
  let told = read();
  const update = () => {
    clearTimeout(timer);
    const now = read();
    if (upright() !== portrait) {
      portrait = !portrait;
      turned?.(portrait);
    }
    if (now && now !== told) {
      told = now;
      tell(now);
    }
  };
  const check = () => {
    clearTimeout(timer);
    timer = setTimeout(update, 120);
  };
  const sizes = new ResizeObserver(check);
  const box = frame.parentElement?.closest<HTMLElement>('[data-room]') ?? frame.parentElement;
  const watch = () => {
    sizes.disconnect();
    if (!box) return;
    sizes.observe(box);
    for (const c of box.children) if (!c.contains(frame)) sizes.observe(c);
    for (const c of box.querySelectorAll('[data-room-beside]')) sizes.observe(c);
  };
  const changes = new MutationObserver(() => {
    watch();
    check();
  });
  watch();
  if (box) changes.observe(box, { childList: true });
  addEventListener('resize', check);
  return {
    portrait: () => {
      portrait = upright();
      return portrait;
    },
    now: () => {
      told = read();
      return told;
    },
    /** Looks again after the layout around the frame changed. */
    update,
    stop() {
      clearTimeout(timer);
      sizes.disconnect();
      changes.disconnect();
      removeEventListener('resize', check);
    },
  };
}
