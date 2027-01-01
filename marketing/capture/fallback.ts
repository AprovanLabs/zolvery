// A draft video for a game that has no file in specs/games/. It plays the game's
// own bot and takes its words from the description and rules. Treat the
// result as a starting point and write a real spec for anything published.
import { readFileSync, existsSync } from 'node:fs';
import { REPO } from '../kit/env.mjs';
import type { Video, Take } from './spec';

export const MUSIC_FOR: Record<string, string[]> = {
  board: ['caravan', 'waltz', 'cardTable'], word: ['marbles', 'porch', 'postcard'], logic: ['tiptoe', 'porch', 'waltz'],
  cards: ['cardTable', 'postcard', 'waltz'], sports: ['gameDay', 'marbles'], party: ['marbles', 'gameDay', 'tiptoe'],
  trivia: ['postcard', 'cardTable', 'porch'], dice: ['cardTable', 'tiptoe', 'marbles'],
};
const TAGS: Record<string, string> = { board: '#boardgames', word: '#wordgames', logic: '#puzzlegame', cards: '#cardgames', sports: '#sportsgames', party: '#partygames', trivia: '#trivia', dice: '#dicegame' };
const h = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);

/** Short numbered steps from the game's rules. */
export function ruleLines(slug: string): string[] {
  const f = `${REPO}/games/${slug}/rules.md`;
  if (!existsSync(f)) return [];
  return [...readFileSync(f, 'utf8').matchAll(/^\d+\. (.+)$/gm)]
    .map((m) => m[1].split(/(?<=[.!?])\s/)[0].replace(/[*`_]/g, '').replace(/\.$/, ''))
    .filter((l) => l.length <= 44);
}

export function fallback(slug: string, m: any, listing: any): Video {
  const cat = listing.category ?? 'board';
  const pool = MUSIC_FOR[cat] ?? MUSIC_FOR.board;
  const first = m.description.split(/(?<=[.!?])\s/)[0];
  const hook = first.length <= 46 ? first : `Have you played ${m.name}?`;
  const lines = ruleLines(slug).slice(0, 3);
  let take: Take;
  if (m.realtime) {
    take = {
      open: { autopilot: 'hard', level: 'easy', seed: 3, h: 860 },
      async setup(c) {
        await c.click(c.btn(/^Start/).first(), { mark: false });
        await c.until(() => c.loc('.z-arena[data-live]').count(), 8000);
        await c.skip(4000);
        if (await c.loc('.z-arena-svg').count()) await c.fit('.z-arena-svg', 6); else await c.autoFit();
      },
      steps: [{ wait: 12 }],
    };
  } else if (m.hasBot && !m.group) {
    take = {
      open: { seed: 2, level: 'easy', botDelay: 700 },
      async prepare(s, o) {
        const r = await s.play(await s.start(o), undefined, 120);
        let at = Math.floor(r.log.length * 0.35);
        while (at > 0 && r.log[at]?.seat !== 0) at--;
        return { replay: r.log.slice(0, at), script: r.log };
      },
      steps: [{ wait: 0.6 }, { auto: 10, gap: 1 }, { wait: 1.5 }],
    };
  } else throw new Error(`${slug} has no bot to drive it. Write specs/games/${slug}.ts with scripted steps.`);
  return {
    format: 'walkthrough', hook, music: pool[h(slug) % pool.length],
    caption: `${m.description} Play ${m.name} free at zolvery.com ${TAGS[cat] ?? ''} #freegames`,
    takes: { main: take },
    shots: [{ take: 'main', from: 0, to: 16, dur: 12, cap: lines.map((l, i) => [`${(i * 33.3).toFixed(1)}%`, l] as [string, string]) }],
  };
}
