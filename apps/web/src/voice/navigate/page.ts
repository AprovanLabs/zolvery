// Reads the controls of the page from the same labels screen readers use, and
// works them as a tap would. Pages need no code of their own for this.
import { browsePath, browsing, readBrowse } from 'zolvery/browse';
import { readable } from '../../analytics/mask';
import { host } from '../../app/host';
import { menuOf } from '../../app/menus';
import { still } from '../../app/motion';
import { goBack, navigate } from '../../app/router';
import { dismiss, modalNow } from '../../app/ui';
import type { Catalog } from './catalog';
import { alsoFor, keyOf, type Place, type Screen, type Target, type Way } from './read';

const CONTROLS = [
  'a[href]',
  'button',
  'input:not([type="hidden"])',
  'textarea',
  'summary',
  '[role="button"]',
  '[role="link"]',
  '[role="option"]',
  '[role="tab"]',
  '[role="menuitem"]',
  '[role="switch"]',
  '[role="checkbox"]',
].join(', ');
/** What voice navigation draws itself, and leftovers of closed layers. */
const OURS = '.voice-dock, .voice-marks, .leaving, .pick-away, .tip, [inert], [aria-hidden="true"]';

const tidy = (t: string | null | undefined) => (t ?? '').replace(/\s+/g, ' ').trim();

/** The text inside `el` that a screen reader would say. */
function textIn(el: Node): string {
  let out = '';
  for (const n of el.childNodes) {
    if (n.nodeType === 3) out += n.textContent;
    else if (n instanceof Element) {
      if (
        n.matches('svg, img, [aria-hidden="true"], input, textarea, small, .row-about, .row-status')
      )
        continue;
      const inner = textIn(n);
      out += /^(DIV|P|H\d|LI|B|STRONG|BR)$/.test(n.tagName) ? ` ${inner} ` : inner;
    }
  }
  return out;
}

function nameOf(el: HTMLElement): string {
  const by = el.getAttribute('aria-labelledby');
  if (by) {
    const t = tidy(
      by
        .split(/\s+/)
        .map((id) => document.getElementById(id)?.textContent ?? '')
        .join(' '),
    );
    if (t) return t;
  }
  const label = tidy(el.getAttribute('aria-label'));
  if (label) return label;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
    const l = el.labels?.[0];
    return tidy(l && textIn(l)) || tidy(el.placeholder);
  }
  const head = el.querySelector('.row-text > :first-child, h1, h2, h3, h4, .bar-label');
  return (
    tidy(head ? textIn(head) : '') ||
    tidy(textIn(el)) ||
    tidy(el.querySelector('b')?.textContent) ||
    tidy(el.getAttribute('title') ?? el.getAttribute('data-tip')) ||
    tidy(el.querySelector('img')?.getAttribute('alt'))
  );
}

/** Controls whose words are fixed, wherever they stand. */
const FIXED = new Set(
  [
    'Close',
    'Back',
    'More',
    'Search',
    'Filter',
    'Rules',
    'Scores',
    'Details',
    'Share',
    'Restart',
    'Favorite',
    'Mute sound',
    'Turn sound on',
    'Try again',
    'Cancel',
    'Done',
    'Dismiss',
    'Not now',
    'Continue',
    'Show more',
    'See all',
    'See standings',
    'See results',
    'Change settings',
    'Play again',
    'Start game',
    'Start practice',
    'Start playing',
    'Open a table',
    'Join table',
    'Add computer',
    'Add a computer',
    'Players',
    'Opponent',
    'Opponents',
    'Difficulty',
    'Computer level',
    'Computer speed',
    'Ranked',
    'More settings',
    'Local',
    'Multiplayer',
    'Notifications',
    'Spoken replies',
    'Tap to talk',
    'Before a move',
    'Before a command',
    '1.5 s',
    '3 s',
    'Ask me',
    'Sign out',
    'View public profile',
    'Favorites',
    'Privacy',
    'Terms',
    'Terms of use',
    'Support',
    'Voice',
    'Touch',
    'Voice control',
    'Voice navigation',
    'Forfeit',
    'Leave',
    'Leave table',
    'Rematch',
    'Copy link',
    'Invite friends',
    'Find players',
    'Feedback',
    'Remix',
    'Save offline',
    'Easy',
    'Medium',
    'Hard',
    'Relaxed',
    'Brisk',
    'Fast',
    'Computer',
    'Pass and play',
    'Friends',
    'Games',
    'Your games',
    'Play',
  ].map(keyOf),
);

/** Done only by hand. */
const BY_HAND =
  /\b(delete|erase|permanently|purchase|buy|subscribe|upgrade|checkout|check out|pay|get (pro|max)|start (pro|max|trial)|choose (pro|max)|manage (billing|subscription|plan)|cancel (plan|subscription)|publish|i accept|accept (the )?terms|agree|payment)\b/i;
/** Asks first. */
const CAREFUL =
  /^(sign out|log out|forfeit|resign|leave|remove|block|unblock|report|discard|reset|revoke|unlist|hide|end|kick|unfriend|withdraw|cancel (invite|invitation|request)|send|submit|decline|turn off voice navigation|allow)\b/i;

/** The layer that takes commands now. */
export function layerNow(): HTMLElement | null {
  const modal = modalNow();
  const lists = [
    ...(modal ?? document).querySelectorAll<HTMLElement>('.pick-list:not([data-sheet])'),
  ];
  return lists.at(-1) ?? modal;
}

const ids = new WeakMap<Element, number>();
let layers = 0;
/** Names the page and the layer over it. */
export function placeNow() {
  const layer = layerNow();
  if (layer && !ids.has(layer)) ids.set(layer, ++layers);
  return `${location.pathname}${location.search} ${layer ? ids.get(layer) : ''}`;
}

const shown = (el: HTMLElement) => {
  if (!el.getClientRects().length) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  return getComputedStyle(el).visibility !== 'hidden';
};

/** Height kept for the pill at the foot of the window. */
const foot = () =>
  Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--voice-room')) ||
  0;

function inView(el: HTMLElement) {
  const r = el.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  const floor = innerHeight - (el.closest('dialog, .nav') ? 0 : foot());
  if (x < 0 || x > innerWidth || y < 0 || y > floor) return false;
  const box = el.closest('.dialog-body, .pick-list');
  if (box && box !== el) {
    const b = box.getBoundingClientRect();
    if (y < b.top || y > b.bottom) return false;
  }
  return true;
}

const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Lets React draw what a press changed. */
export async function settled() {
  await wait(60);
  await frame();
}

function setValue(el: HTMLInputElement, v: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

const GONE = 'That is no longer on the page';

function press(el: HTMLElement) {
  if (!el.isConnected) return GONE;
  if ((el as HTMLButtonElement).disabled) return "That can't be used right now";
  el.click();
  return undefined;
}

function shut() {
  const layer = layerNow();
  if (layer?.matches('[role="listbox"]:not([data-sheet])'))
    layer.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }),
    );
  else dismiss();
}

function scroller(): Element {
  const layer = layerNow();
  if (layer) return layer.querySelector(':scope > .dialog-body') ?? layer;
  const stage = document.querySelector('.play-stage:has(+ .voice-dock[data-split])');
  if (stage && stage.scrollHeight > stage.clientHeight + 1) return stage;
  return document.scrollingElement ?? document.documentElement;
}

function scroll(way: Way): boolean {
  const behavior: ScrollBehavior = still() ? 'instant' : 'smooth';
  if (way === 'left' || way === 'right') {
    const root = layerNow() ?? document;
    const arrow = [...root.querySelectorAll<HTMLElement>('.spot-turn button')].find(
      (b) => /next/i.test(nameOf(b)) === (way === 'right') && inView(b),
    );
    if (arrow) {
      if (arrow.getAttribute('aria-disabled') === 'true') return false;
      arrow.click();
      return true;
    }
    const row = [...root.querySelectorAll<HTMLElement>('[data-scroll]')].find(
      (r) => inView(r) && r.scrollWidth > r.clientWidth + 1,
    );
    if (!row) return false;
    row.scrollBy({ left: (way === 'right' ? 0.7 : -0.7) * row.clientWidth, behavior });
    return true;
  }
  const el = scroller();
  const most = el.scrollHeight - el.clientHeight;
  const at = el.scrollTop;
  const page = Math.max(
    120,
    (el.clientHeight - (el === document.scrollingElement ? foot() : 0)) * 0.8,
  );
  const to = Math.max(
    0,
    Math.min(
      most,
      way === 'top' ? 0 : way === 'bottom' ? most : at + (way === 'down' ? page : -page),
    ),
  );
  if (Math.abs(to - at) < 2) return false;
  el.scrollTo({ top: to, behavior });
  return true;
}

function back(): boolean {
  const arrow = document.querySelector<HTMLElement>('.topbar .back');
  if (arrow && shown(arrow)) {
    arrow.click();
    return true;
  }
  if (goBack()) return true;
  if (host.leave) {
    host.leave();
    return true;
  }
  if (location.pathname === '/' && !location.search) return false;
  navigate('/');
  return true;
}

/** Goes somewhere as a link would, closing what is open over the page. */
export function go(to: string) {
  shut();
  if (location.pathname + location.search === to) window.scrollTo(0, 0);
  else navigate(to, false, false, true);
}

const searchField = () => document.querySelector<HTMLInputElement>('.finder input');

function showResults(q: string) {
  shut();
  const field = searchField();
  // A list for choosing a game keeps its search on the page.
  if (field && location.pathname !== '/') return setValue(field, q);
  const here = location.pathname === '/' && browsing(readBrowse(location.search));
  navigate(browsePath({ q }), here);
  window.scrollTo(0, 0);
}

const ABOUT: [RegExp, string][] = [
  [/^\/$/, 'The home page, listing games'],
  [/^\/browse/, 'A page of the catalog, listing games of one kind'],
  [/^\/play\//, 'The page of one game'],
  [/^\/account/, "The player's account and settings"],
  [/^\/(table|tables)/, 'Online games with other players'],
  [/^\/boards\//, 'Leaderboards of one game'],
];

export interface Seen {
  screen: Screen;
  /** The element of each target. */
  els: HTMLElement[];
  /** Changes with the page or the layer over it. */
  key: string;
}

export interface Around {
  catalog: Catalog | null;
  places: Place[];
}

/** Reads the controls that can be used now. */
export function look({ catalog, places }: Around): Seen {
  const layer = layerNow();
  const root: ParentNode = layer ?? document.body;
  const targets: Target[] = [];
  const els: HTMLElement[] = [];
  const links = new Map<string, number>();
  const here = /^\/(?:play|boards|archive)\/([^/]+)/.exec(location.pathname)?.[1];
  const house = (slug: string | undefined) => {
    const g = slug ? catalog?.bySlug.get(decodeURIComponent(slug)) : undefined;
    return g && !g.ownerId ? g : undefined;
  };
  const game = house(here);
  // Words on the page of a game someone made are that maker's.
  const foreign = !!here && !game;
  const terms = !!layer?.querySelector('.terms-press');

  for (const el of root.querySelectorAll<HTMLElement>(CONTROLS)) {
    if (el.closest(OURS) || (el as HTMLButtonElement).disabled) continue;
    if (el.getAttribute('aria-disabled') === 'true') continue;
    if (!shown(el)) continue;
    if (el.matches('.spot[tabindex="-1"]')) continue;
    const input = el instanceof HTMLInputElement ? el : null;
    if ((input || el instanceof HTMLTextAreaElement) && (el as HTMLInputElement).readOnly) continue;
    if (input?.type === 'search' && el.closest('.finder')) continue;

    let name = nameOf(el);
    const also: string[] = [];
    const role = el.getAttribute('role');
    const t: Target = { name, kind: 'button', press: () => press(el) };

    if (el instanceof HTMLAnchorElement) {
      t.kind = 'link';
      const url = new URL(el.href, location.href);
      if (url.origin !== location.origin || el.target === '_blank' || el.hasAttribute('download'))
        t.refuse = 'That opens outside Zolvery. Tap it yourself';
      else {
        t.to = url.pathname + url.search;
        const slug = /^\/play\/([^/]+)$/.exec(url.pathname)?.[1];
        if (slug) t.game = decodeURIComponent(slug);
      }
      if (el.matches('.brand')) {
        name = 'Home';
        also.push('zolvery');
      }
      if (el.matches('.acct-me')) {
        name = 'Account';
        also.push('settings', 'my account', 'account settings');
      }
      const card = el.closest('.featured')?.querySelector('h3')?.textContent;
      if (card && t.game) {
        also.push(name, `play ${card}`);
        name = card;
      }
    }
    if (el.matches('.topbar .back')) {
      t.back = true;
      also.push('back');
    }
    // "Filter, 2 on" and "Friends, 1 request".
    const comma = /^([^,]{3,24}), \d/.exec(name);
    if (comma && el.hasAttribute('aria-label')) {
      also.push(name);
      name = comma[1];
    }
    const visible = tidy(el.querySelector('.bar-label')?.textContent);
    if (visible && visible !== name) also.push(visible);

    const pressed =
      el.getAttribute('aria-pressed') ??
      el.getAttribute('aria-checked') ??
      el.getAttribute('aria-selected');
    const group = el.parentElement?.closest(
      'fieldset[aria-label], [role="group"][aria-label], [role="listbox"], [role="radiogroup"]',
    );
    if (input?.type === 'checkbox' || role === 'switch' || role === 'checkbox') {
      t.kind = 'switch';
      t.on = input ? input.checked : pressed === 'true';
    } else if (input && (input.type === 'number' || input.type === 'range')) {
      t.kind = 'number';
      t.value = input.value;
      t.range = [
        input.min === '' ? 0 : Number(input.min),
        input.max === '' ? 9999 : Number(input.max),
      ];
      t.enter = (n) => {
        if (!input.isConnected) return GONE;
        setValue(input, String(n));
        setTimeout(
          () => input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })),
          30,
        );
        return undefined;
      };
    } else if (input?.type === 'file') {
      t.refuse = 'Choosing a file needs a tap';
    } else if (
      (input && !['button', 'submit', 'reset', 'radio'].includes(input.type)) ||
      el instanceof HTMLTextAreaElement
    ) {
      t.kind = 'text';
      name ||= 'Text field';
    } else if (role === 'combobox') {
      t.kind = 'menu';
      t.value = tidy(el.textContent);
      const menu = menuOf(el);
      if (menu)
        t.menu = {
          labels: menu.labels,
          choose: (i) => {
            const now = el.isConnected ? menuOf(el) : null;
            if (!now || now.labels[i] !== menu.labels[i]) return GONE;
            now.choose(i);
            return undefined;
          },
        };
    } else if (role === 'option' || (pressed !== null && group)) {
      t.kind = 'option';
      t.on = pressed === 'true';
      if (group) t.group = tidy(group.getAttribute('aria-label'));
    } else if (pressed !== null) t.on = pressed === 'true';
    if (!name) continue;
    t.name = name;
    if (!t.group && /^see all$/i.test(name)) {
      const sec = el.closest('.section')?.querySelector('.section-title')?.firstChild?.textContent;
      if (sec) t.group = tidy(sec);
    }

    t.main = el.matches('.btn-primary, [data-primary]') || undefined;
    t.minor = (el.matches('.row-btn') && !!el.closest('li')) || undefined;
    t.seen = inView(el);
    t.bar = !!el.closest('.topbar') || undefined;
    t.also = [...new Set([...also, ...alsoFor(name)])];
    if (t.game && house(t.game) && keyOf(house(t.game)!.manifest.name) === keyOf(name))
      t.also.push(...(house(t.game)!.meta?.aliases ?? []));

    const said = t.kind === 'switch' ? `turn ${t.on ? 'off' : 'on'} ${name}` : name;
    const listed =
      !!t.game && !!house(t.game) && keyOf(house(t.game)!.manifest.name) === keyOf(name);
    if (!t.refuse && !listed) {
      if (BY_HAND.test(name) || (el.closest('.terms-agree') && t.kind === 'switch'))
        t.refuse = 'Do that one yourself, by hand';
      else if (t.main && (terms || el.closest('.terms-accept')))
        t.refuse = 'Accepting the terms needs a tap';
      else if (
        /^\/(moderation|review|make\/|plans)/.test(location.pathname) &&
        t.kind !== 'link' &&
        !el.closest('.topbar, .dialog-head')
      )
        t.refuse = 'Use that control by hand';
    }
    if (
      listed
        ? false
        : CAREFUL.test(said) ||
          (t.main &&
            layer?.matches('dialog') &&
            /\?$/.test(tidy(layer.querySelector('h2')?.textContent)))
    )
      t.caution = 'Say yes to go ahead';
    else if (/^restart$/i.test(name)) t.caution = 'This ends the game under way';

    const fixed = FIXED.has(keyOf(name)) || name === 'Home' || name === 'Account';
    t.open =
      t.kind !== 'text' &&
      (listed ||
        (!foreign &&
          (fixed || readable(el) || (!!t.group && FIXED.has(keyOf(t.group)) && readable(group)))));
    if (t.open && t.group && !readable(group) && !FIXED.has(keyOf(t.group))) t.open = false;

    // The same link twice on a page is one choice, the one in view.
    if (t.to && !t.back) {
      const k = `${t.to} ${keyOf(name)}`;
      const was = links.get(k);
      if (was !== undefined) {
        if (t.seen && !targets[was].seen) {
          targets[was] = t;
          els[was] = el;
        }
        continue;
      }
      links.set(k, targets.length);
    }
    targets.push(t);
    els.push(el);
  }

  // Actions kept under More answer to their names without opening it.
  if (!layer)
    for (const el of document.querySelectorAll<HTMLElement>('.folded-home .folded > .bar-btn')) {
      const name = nameOf(el);
      if (!name || (el as HTMLButtonElement).disabled) continue;
      targets.push({
        name,
        kind: 'button',
        also: alsoFor(name),
        minor: true,
        open: !foreign && FIXED.has(keyOf(name)),
        ...(BY_HAND.test(name) ? { refuse: 'Do that one yourself, by hand' } : {}),
        ...(CAREFUL.test(name) ? { caution: 'Say yes to go ahead' } : {}),
        press: () => press(el),
      });
      els.push(el);
    }

  const about = [
    ABOUT.find(([r]) => r.test(location.pathname))?.[1] ?? 'A page of the app',
    game ? `Game: ${game.manifest.name}` : '',
    layer
      ? layer.matches('[role="listbox"]')
        ? 'A menu of options is open'
        : 'A dialog is open'
      : '',
  ]
    .filter(Boolean)
    .join('. ');

  return {
    els,
    key: placeNow(),
    screen: {
      about,
      layer: !!layer,
      targets,
      places: places.filter((p) => p.to !== location.pathname + location.search),
      catalog,
      go,
      back,
      close: shut,
      scroll,
      browsing: /^\/(browse(\/.*)?)?$/.test(location.pathname),
      searches: !!catalog?.games.length && (!layer || !!layer.querySelector('.finder input')),
      search: showResults,
    },
  };
}
