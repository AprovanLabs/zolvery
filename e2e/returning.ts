// Players in browser tests arrive knowing every game's rules, so the rules a
// newcomer sees don't stand in the way. Playwright has no setting for a script
// in every context, so this wraps how browsers open them. It covers specs that
// import plain `@playwright/test` and contexts that tests open themselves.
import { type Browser, type BrowserContext, chromium } from '@playwright/test';

// The list in apps/web/src/play/known.ts.
const KEY = 'zolvery.known';
const ALL = '"all"';

// Init scripts may run in either order, so each leaves word for the other.
function mark([key, all, fresh]: [string, string, boolean]) {
  const w = window as Window & { newcomer?: boolean };
  if (window !== window.top) return;
  if (fresh) w.newcomer = true;
  try {
    const kept = localStorage.getItem(key);
    if (w.newcomer) {
      if (kept === null || kept === all) localStorage.setItem(key, '[]');
    } else if (kept === null) localStorage.setItem(key, all);
  } catch {}
}

async function prepare(context: BrowserContext) {
  await context.addInitScript(mark, [KEY, ALL, false] as [string, string, boolean]);
  return context;
}

function wrap(browser: Browser) {
  const open = browser.newContext.bind(browser);
  browser.newContext = async (o) => prepare(await open(o));
  const page = browser.newPage.bind(browser);
  browser.newPage = async (o) => {
    const p = await page(o);
    await prepare(p.context());
    return p;
  };
  return browser;
}

/** Makes every browser launched from here on hold returning players. */
export function returningPlayers() {
  const type = Object.getPrototypeOf(chromium) as typeof chromium & { wrapped?: true };
  if (type.wrapped) return;
  type.wrapped = true;
  const launch = type.launch;
  type.launch = async function (...args) {
    return wrap(await launch.apply(this, args));
  };
}

/** Makes players in `context` newcomers to every game. Call before opening a page. */
export const newcomers = (context: BrowserContext) =>
  context.addInitScript(mark, [KEY, ALL, true] as [string, string, boolean]);
