// Runs a game's rules offline, to find good seeds and pre-play matches.
import * as R from 'zolvery/runtime';
import { readFileSync, existsSync } from 'node:fs';
import { catalog as built, json } from '../kit/env.mjs';
import { config, executor } from './setup';

export const catalog = built();
export function sim(slug: string) {
  const g = catalog.find((x: any) => x.slug === slug);
  if (!g) throw new Error('no game ' + slug);
  const m = g.manifest;
  const program = readFileSync(g.root + g.rules.replace(/^\/g/, ''), 'utf8');
  const load = g.data ? async (k: string) => { const p = `${g.root}/${g.version}/data/${k}.json`; return existsSync(p) ? json(p) : null; } : undefined;
  const rules: any = R.sandboxRules(executor(), program, load as any);
  const start = async (o: any = {}) => rules.call('start', await config(slug, m, o));
  const bot = (match: any, seat = match.turn[0], strength = seat === 0 ? 'hard' : undefined) => rules.call('bot', strength ? { match, seat, strength } : { match, seat });
  const move = async (match: any, move: any, seat = match.turn[0]) => { const r = await rules.call('move', { match, seat, move }); if (!r.ok) throw new Error(r.reason); return r.match; };
  /** Play until `stop(match, log)` or the end. */
  const play = async (match: any, stop: (m: any, log: any[]) => any = () => false, max = 400, choose?: (m: any, seat: number, i: number) => any) => {
    const log: any[] = [], hist = [match];
    while (!match.result && log.length < max && !stop(match, log)) {
      const seat = match.turn.find((s: number) => s !== 0) ?? match.turn[0];
      const mv = (await choose?.(match, seat, log.length)) ?? (await bot(match, seat));
      if (!mv) break;
      match = await move(match, mv, seat); log.push({ seat, move: mv }); hist.push(match);
    }
    return { match, log, hist };
  };
  return { m, rules, start, bot, move, play };
}
