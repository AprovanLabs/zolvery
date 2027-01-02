import type { IncomingMessage } from 'node:http';
import { expect, it } from 'vitest';
import { CLIENT_HEADER } from 'zolvery/platform';
import { metaOf, storedMeta } from './meta';

const of = (agent?: string, client?: string, commit?: unknown) =>
  storedMeta({
    version: 'v',
    meta: metaOf(
      { headers: { 'user-agent': agent, [CLIENT_HEADER]: client } } as unknown as IncomingMessage,
      commit,
    ),
  })!;

const K = 'AppleWebKit/537.36 (KHTML, like Gecko)';
const W = 'AppleWebKit/605.1.15 (KHTML, like Gecko)';
const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)';
const WIN = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)';
const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X)';

it.each([
  [`${WIN} ${K} Chrome/140.0.0.0 Safari/537.36`, 'Windows', 'Chrome 140'],
  [`${WIN} ${K} HeadlessChrome/140.0.0.0 Safari/537.36`, 'Windows', 'Chrome 140'],
  [`${WIN} ${K} Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0`, 'Windows', 'Edge 140'],
  [`${WIN} ${K} Chrome/140.0.0.0 Safari/537.36 OPR/124.0.0.0`, 'Windows', 'Opera 124'],
  [
    'Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0',
    'Linux',
    'Firefox 142',
  ],
  [`${MAC} ${W} Version/18.5 Safari/605.1.15`, 'macOS', 'Safari 18.5'],
  [
    `Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) ${K} Chrome/140.0.0.0 Safari/537.36`,
    'ChromeOS',
    'Chrome 140',
  ],
  [
    `Mozilla/5.0 (Linux; Android 10; K) ${K} Chrome/140.0.0.0 Mobile Safari/537.36`,
    'Android',
    'Chrome 140',
  ],
  [
    `Mozilla/5.0 (Linux; Android 14; SM-S918B) ${K} SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36`,
    'Android 14',
    'Samsung Internet 27',
  ],
  [
    `Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) ${K} Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36`,
    'Android 14',
    'Android WebView 140',
  ],
  [`${IPHONE} ${W} Version/17.5 Mobile/15E148 Safari/604.1`, 'iOS 17.5', 'Safari 17.5'],
  [`${IPHONE} ${W} CriOS/140.0.0.0 Mobile/15E148 Safari/604.1`, 'iOS 17.5', 'Chrome 140'],
  [`${IPHONE} ${W} FxiOS/142.0 Mobile/15E148 Safari/605.1.15`, 'iOS 17.5', 'Firefox 142'],
  [
    `Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) ${W} Version/26.1 Mobile/15E148 Safari/604.1`,
    'iOS 26.1',
    'Safari 26.1',
  ],
  [
    `Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) ${W} Version/17.0 Mobile/15E148 Safari/604.1`,
    'iPadOS 17',
    'Safari 17',
  ],
  ['curl/8.0', null, null],
  ['Chrome/<b>', null, null],
])('reads %s', (agent, os, browser) => {
  expect(of(agent, 'web')).toEqual({
    platform: 'web',
    os,
    browser,
    appVersion: null,
    commit: null,
    gameVersion: 'v',
  });
});

it('names phone apps and their release', () => {
  expect(of(`${IPHONE} ${W} Mobile/15E148 ZolveryApp/2`, 'ios/1.2')).toMatchObject({
    platform: 'ios',
    os: 'iOS 17.5',
    browser: 'WebKit',
    appVersion: '1.2',
  });
  expect(of(`${MAC} ${W} Mobile/15E148 ZolveryApp/2`, 'other')).toMatchObject({
    platform: 'other',
    os: 'iPadOS',
    appVersion: null,
  });
  expect(of('Zolvery/1.1 ZolveryApp/2')).toMatchObject({
    platform: 'ios',
    os: 'iOS',
    browser: null,
    appVersion: '1.1',
  });
  expect(of(undefined, 'android')).toMatchObject({ platform: 'android', os: 'Android' });
  expect(of()).toMatchObject({ platform: 'other', os: null, browser: null });
});

it('keeps only commits that look like one', () => {
  expect(of('', 'web', '0123456789ab').commit).toBe('0123456789ab');
  for (const bad of ['abc', 'g'.repeat(12), 'a'.repeat(41), 1234567, null, {}])
    expect(of('', 'web', bad).commit).toBeNull();
  expect(storedMeta({ meta: null, version: 'v' })).toBeNull();
});
