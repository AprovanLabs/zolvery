// A stand-in for PostHog in browser tests.
import { gunzipSync } from 'node:zlib';
import { type BrowserContext, expect, type Page } from '@playwright/test';

interface Sent {
  event: string;
  properties: Record<string, any>;
}

const unzip = (b: Buffer) => (b[0] === 0x1f && b[1] === 0x8b ? gunzipSync(b) : b).toString();
/** Recordings pack parts of themselves as gzip held in a string. */
const unpack = (v: any): any => {
  if (Array.isArray(v)) return v.map(unpack);
  if (v && typeof v === 'object')
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, unpack(x)]));
  if (typeof v === 'string' && v.startsWith('\u001f\u008b'))
    return unpack(JSON.parse(unzip(Buffer.from(v, 'latin1'))));
  return v;
};

/** Answers for PostHog and keeps what browsers send it. */
export async function posthog(context: BrowserContext, { human = true } = {}) {
  const sent: Sent[] = [];
  const asked: string[] = [];
  if (human)
    await context.addInitScript(() => {
      Object.defineProperty(Navigator.prototype, 'webdriver', { get: () => false });
      Object.defineProperty(Navigator.prototype, 'userAgentData', { get: () => undefined });
    });
  await context.route(/posthog\.com/, async (route) => {
    const req = route.request();
    const { pathname } = new URL(req.url());
    asked.push(pathname);
    const headers = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
    if (pathname.startsWith('/array/'))
      return route.fulfill({
        headers,
        json: {
          supportedCompression: ['gzip', 'gzip-js'],
          hasFeatureFlags: false,
          autocapture_opt_out: false,
          // As PostHog's servers answer: clicks come only as `$elements_chain`.
          elementsChainAsString: true,
          capturePerformance: { network_timing: true, web_vitals: true },
          consoleLogRecordingEnabled: true,
          sessionRecording: { endpoint: '/s/', consoleLogRecordingEnabled: true },
        },
      });
    const body = req.postDataBuffer();
    if (body?.length && !pathname.startsWith('/flags')) {
      const got = JSON.parse(unzip(body));
      for (const e of Array.isArray(got) ? got : (got.batch ?? [got])) sent.push(unpack(e));
    }
    await route.fulfill({ headers, json: { status: 1 } });
  });
  const named = (event: string) => sent.filter((e) => e.event === event);
  const seen = (event: string) =>
    expect.poll(() => named(event).length, { message: event, timeout: 15_000 }).toBeGreaterThan(0);
  return { sent, asked, named, seen, text: () => JSON.stringify(sent) };
}

export const ask = (page: Page) => page.getByRole('complementary', { name: 'Website analytics' });
export const allowed = (context: BrowserContext) =>
  context.addInitScript(() => {
    if (window === window.top) localStorage.setItem('zolvery.analytics', '"on"');
  });
export const kept = (page: Page) =>
  page.evaluate(() =>
    [...Object.keys(localStorage), ...Object.keys(sessionStorage)].filter((k) => /ph_/.test(k)),
  );

/** Moves within the app, as a link would. */
export const move = (page: Page, to: string) =>
  page.evaluate((to) => {
    history.pushState(null, '', to);
    dispatchEvent(new PopStateEvent('popstate'));
  }, to);
