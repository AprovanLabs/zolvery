// Prepares a stylesheet for drawing a page inside an SVG image. It works on the
// text, because browsers can't write back every rule they parsed.

// Chromium drops web fonts when an image holds an <html> or <body>, so both
// become elements of their own, and selectors follow them.
export const STAND_IN: Record<string, string> = { html: 'z-html', body: 'z-body' };

/** Points a selector at the stand-ins for <html> and <body>. */
export const retarget = (selector: string) =>
  selector
    .replace(/:root\b/g, STAND_IN.html)
    .replace(/(^|[\s>+~,(])(html|body)(?=$|[\s>+~,.:#[)])/g, (_, a, t) => a + STAND_IN[t]);

/** Index of the first of `stops` at or after `i` outside strings and comments. */
function scan(css: string, i: number, stops: string): number {
  for (; i < css.length; i++) {
    const c = css[i];
    if (c === '\\') i++;
    else if (c === '"' || c === "'") {
      for (i++; i < css.length && css[i] !== c; i++) if (css[i] === '\\') i++;
    } else if (c === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 1;
    } else if (stops.includes(c)) return i;
  }
  return css.length;
}

function closing(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    i = scan(css, i, '{}');
    depth += css[i] === '{' ? 1 : -1;
    if (!depth) return i;
  }
  return css.length;
}

/**
 * The rules in force now, with media queries settled by `matches`. An image has
 * no pointer or motion preference of its own.
 */
export function settleCss(css: string, matches: (query: string) => boolean): string {
  let out = '';
  let i = 0;
  while (i < css.length) {
    const at = scan(css, i, '{;');
    if (at >= css.length) break;
    if (css[at] === ';') {
      const said = css.slice(i, at).trim();
      if (said.startsWith('@layer')) out += `${said};`;
      i = at + 1;
      continue;
    }
    const head = css
      .slice(i, at)
      .replace(/\/\*[\s\S]*?\*\//g, ' ')
      .trim();
    const end = closing(css, at);
    const body = css.slice(at + 1, end);
    i = end + 1;
    const rule = /^@([\w-]+)/.exec(head)?.[1].toLowerCase();
    if (!rule) out += `${retarget(head)}{${body}}`;
    else if (rule === 'media') {
      if (matches(head.slice(6).trim())) out += settleCss(body, matches);
    } else if (rule === 'font-face')
      // A font allowed to swap in later is left out of an image.
      out += `${head}{${body.replace(/font-display\s*:[^;}]*(;|$)/g, '')}}`;
    else if (['supports', 'container', 'layer', 'scope'].includes(rule))
      out += `${head}{${settleCss(body, matches)}}`;
    else if (!rule.endsWith('keyframes')) out += `${head}{${body}}`;
  }
  return out;
}
