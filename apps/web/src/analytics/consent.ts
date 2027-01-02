// Whether this visitor takes part in website analytics.
import type { AnalyticsConsent } from 'zolvery/platform';
import { forget, recall, remember } from '../app/memory';

export type Choice = 'on' | 'off';
export const CHOICE_KEY = 'analytics';

/** Time zones of the United States, where analytics may start before a visitor answers. */
const US = new Set([
  'America/New_York',
  'America/Detroit',
  'America/Chicago',
  'America/Denver',
  'America/Boise',
  'America/Phoenix',
  'America/Los_Angeles',
  'America/Anchorage',
  'America/Juneau',
  'America/Sitka',
  'America/Metlakatla',
  'America/Yakutat',
  'America/Nome',
  'America/Adak',
  'America/Menominee',
  'America/Indianapolis',
  'America/Louisville',
  'Pacific/Honolulu',
]);
export const inUs = (zone: string) =>
  US.has(zone) || /^America\/(Indiana|Kentucky|North_Dakota)\//.test(zone);

export interface Visitor {
  choice: Choice | null;
  /** The browser asks sites not to track, through Global Privacy Control or Do Not Track. */
  refuses: boolean;
  zone: string;
}

export interface Standing {
  on: boolean;
  /** `ask` waits for an answer. `tell` says analytics is on and offers to stop. */
  prompt: 'ask' | 'tell' | null;
}

export function standing(consent: AnalyticsConsent, v: Visitor): Standing {
  if (v.choice) return { on: v.choice === 'on', prompt: null };
  if (v.refuses) return { on: false, prompt: null };
  if (consent === 'notice' && inUs(v.zone)) return { on: true, prompt: 'tell' };
  return { on: false, prompt: 'ask' };
}

export function visitor(): Visitor {
  const n = navigator as Navigator & { globalPrivacyControl?: boolean };
  const choice = recall<unknown>(CHOICE_KEY);
  let zone = '';
  try {
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? '';
  } catch {}
  return {
    choice: choice === 'on' || choice === 'off' ? choice : null,
    refuses: n.globalPrivacyControl === true || n.doNotTrack === '1',
    zone,
  };
}

export const choose = (c: Choice) => remember(CHOICE_KEY, c);

/** Removes everything analytics kept in this browser about the visitor. */
export function erase() {
  forget('analytics.visits');
  for (const get of [() => localStorage, () => sessionStorage]) {
    try {
      const s = get();
      for (const k of Object.keys(s)) if (/^(__)?ph_/.test(k)) s.removeItem(k);
    } catch {}
  }
}
