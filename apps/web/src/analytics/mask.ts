// What recordings show. Text is masked unless it sits inside `[data-replay="show"]`.
import { cleanUrl, type Known } from './scrub';

/** Elements left out of recordings. Games run in frames the recorder can't see into. */
export const BLOCKED = [
  '[data-replay="block"]',
  'iframe',
  'canvas',
  'video',
  'audio',
  'object',
  'embed',
  'input[type="file"]',
  'meta:not([charset]):not([name="viewport"])',
  'link:not([rel="stylesheet"])',
].join(', ');

/** Chrome that reads the same for everyone. */
const SHARED = '.brand, .nav, .topbar > .back';

export function readable(el: Element | null | undefined): boolean {
  if (!el?.closest) return false;
  const mark = el.closest('[data-replay]');
  return mark ? mark.getAttribute('data-replay') === 'show' : !!el.closest(SHARED);
}

export const stars = (text: string) => text.replace(/\S/g, '*');

export const maskText = (text: string, el?: Element | null) => (readable(el) ? text : stars(text));

/** Attributes that only shape how things look. */
const LOOKS = new Set([
  'class',
  'id',
  'rel',
  'type',
  'role',
  'lang',
  'dir',
  'width',
  'height',
  'charset',
  'media',
  'tabindex',
  'hidden',
  'open',
  'disabled',
  'checked',
  'selected',
  'inert',
  'loading',
  'decoding',
  'draggable',
  'for',
  'viewBox',
  'viewbox',
  'fill',
  'stroke',
  'd',
  'points',
  'transform',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'cx',
  'cy',
  'r',
  'rx',
  'ry',
  'opacity',
  'offset',
  'xmlns',
  'focusable',
  'preserveAspectRatio',
  'clip-path',
  'clip-rule',
  'fill-rule',
  'stop-color',
  'stop-opacity',
  'gradientUnits',
  'gradientTransform',
  'fill-opacity',
  'stroke-width',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-dasharray',
  'stroke-dashoffset',
  'stroke-opacity',
  'stroke-miterlimit',
  'aria-hidden',
  'aria-expanded',
  'aria-pressed',
  'aria-checked',
  'aria-selected',
  'aria-current',
  'aria-disabled',
  'aria-busy',
  'aria-haspopup',
  'aria-orientation',
  'aria-modal',
  'aria-live',
  'aria-labelledby',
  'aria-describedby',
  'aria-controls',
]);
/** Attributes that tell whether a toggle is on. */
const OFF: Record<string, string | null> = {
  'aria-pressed': 'false',
  'aria-checked': 'false',
  fill: 'none',
  class: null,
};
/** Words for people, kept where text is readable. */
const WORDS = new Set(['aria-label', 'title', 'alt', 'placeholder']);
const ASSET = /^\/(assets\/[\w.-]+|g\/[0-9a-f]{32}\/icon(\/[0-9a-f]+)?)$/;
const FLAG = /^(true|false|-?\d{1,4}|[a-z]{1,16})?$/;

export const maskAttribute =
  (known: Known) =>
  (name: string, value: string, el?: Element | null): string => {
    if (name === '_cssText' || name.startsWith('rr_')) return value;
    if (
      Object.hasOwn(OFF, name) &&
      el?.closest?.('[data-replay]')?.getAttribute('data-replay') === 'hide'
    )
      return OFF[name] ?? value.replace(/\s*bar-filled/, '');
    if (LOOKS.has(name)) return value;
    const tag = el?.tagName.toLowerCase();
    if (name === 'style') return /url\(/i.test(value) ? '' : value;
    if (name === 'href') {
      if (value.startsWith('#')) return tag === 'use' ? value : '#';
      if (tag === 'link') return value;
      return readable(el) ? cleanUrl(value, known) : '#';
    }
    if (name === 'src') {
      if (!readable(el)) return '';
      try {
        const u = new URL(value, known.origin);
        return u.origin === known.origin && ASSET.test(u.pathname) ? u.href : '';
      } catch {
        return '';
      }
    }
    if (tag === 'meta') return name === 'name' || name === 'content' ? value : '';
    if (name === 'value') return tag === 'input' || tag === 'textarea' ? stars(value) : '';
    if (WORDS.has(name)) return readable(el) ? value : '';
    if (name.startsWith('data-')) {
      if (value === 'true' || value === 'false') return value;
      return readable(el) && FLAG.test(value) ? value : '';
    }
    return '';
  };
