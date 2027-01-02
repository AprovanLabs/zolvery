// Where and on what feedback was sent. Every value is a fixed name or a few digits, so
// nothing a caller wrote freely is kept, and neither is the user agent itself.
import type { IncomingMessage } from 'node:http';
import { type FeedbackMeta, type FlagClient, IOS_AGENT, isAppPlatform } from 'zolvery/platform';
import { clientOf } from '../core/http';

/** Characters of a user agent read. */
const AGENT_MAX = 512;

type Stored = Omit<FeedbackMeta, 'gameVersion'>;

const named = (name: string, version?: string) => (version ? `${name} ${version}` : name);

/** Major and minor of a dotted version, without a trailing `.0`. */
const short = (v: string | undefined) =>
  v?.replaceAll('_', '.').split('.').slice(0, 2).join('.').replace(/\.0$/, '');

const V = String.raw`(\d{1,4}(?:[._]\d{1,4})?)`;
const find = (agent: string, pattern: string) => new RegExp(pattern).exec(agent)?.[1];

// Browsers built on another name that one too, so they come first.
const BROWSERS: [name: string, token: string, minor?: true][] = [
  ['Edge', 'Edg(?:e|A|iOS)?'],
  ['Opera', '(?:OPR|OPiOS|OPT)'],
  ['Samsung Internet', 'SamsungBrowser'],
  ['Firefox', '(?:Firefox|FxiOS)'],
  ['Chrome', '(?:(?:Headless)?Chrome|CriOS)'],
  ['Safari', 'Version', true],
];

function browserIn(agent: string): string | null {
  if (agent.includes(IOS_AGENT)) return /AppleWebKit/.test(agent) ? 'WebKit' : null;
  if (/Android/.test(agent) && /; wv\)/.test(agent))
    return named('Android WebView', find(agent, String.raw`Chrome/(\d{1,4})`));
  for (const [name, token, minor] of BROWSERS) {
    if (name === 'Safari' && !agent.includes('Safari/')) continue;
    const v = find(agent, String.raw`\b${token}/${V}`);
    if (v) return named(name, minor ? short(v) : v.split(/[._]/)[0]);
  }
  return null;
}

function osIn(agent: string, platform: FlagClient['platform']): string | null {
  const apple = /\b(iPhone|iPad|iPod)\b/.exec(agent)?.[1];
  if (apple) {
    let v = short(find(agent, String.raw`OS ${V}`));
    // From iOS 26 Safari keeps saying 18, and its own version tells the truth.
    const safari = short(find(agent, String.raw`Version/${V}`));
    if (safari && v && Number.parseInt(safari, 10) >= 26 && Number.parseInt(v, 10) < 26) v = safari;
    return named(apple === 'iPad' ? 'iPadOS' : 'iOS', v);
  }
  if (/Android/.test(agent)) {
    // Chrome says the same for every Android device.
    const frozen = agent.includes('Android 10; K)');
    return named('Android', frozen ? undefined : short(find(agent, String.raw`Android ${V}`)));
  }
  if (/Windows/.test(agent)) return 'Windows';
  if (/\bCrOS\b/.test(agent)) return 'ChromeOS';
  if (/Macintosh|Mac OS X/.test(agent))
    return platform === 'ios' || agent.includes(IOS_AGENT) ? 'iPadOS' : 'macOS';
  if (/Linux|X11/.test(agent)) return 'Linux';
  return platform === 'ios' ? 'iOS' : platform === 'android' ? 'Android' : null;
}

/** What to store beside feedback from this request. An unusable commit is left out. */
export function metaOf(req: IncomingMessage, commit: unknown): string {
  const { platform, version } = clientOf(req);
  const agent = (req.headers['user-agent'] ?? '').slice(0, AGENT_MAX);
  const meta: Stored = {
    platform,
    os: osIn(agent, platform),
    browser: browserIn(agent),
    appVersion: isAppPlatform(platform) ? (version ?? null) : null,
    commit: typeof commit === 'string' && /^[0-9a-f]{7,40}$/.test(commit) ? commit : null,
  };
  return JSON.stringify(meta);
}

/** The stored metadata of one piece of feedback, or null for a piece from before it was kept. */
export function storedMeta(r: { meta: string | null; version: string }): FeedbackMeta | null {
  if (!r.meta) return null;
  const { platform, os, browser, appVersion, commit } = JSON.parse(r.meta) as Stored;
  return { platform, os, browser, appVersion, commit, gameVersion: r.version };
}
