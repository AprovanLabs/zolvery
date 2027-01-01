// The one account of a shared entry that its preview's words and picture come from.
import {
  entryLine,
  partsOf,
  previewOf,
  type SharedEntry,
  sharedStanding,
  verdict,
} from 'zolvery/platform';
import { pictureOf, type Scene } from 'zolvery/runtime';
import { clip } from '../tables/words';
import { span } from './place';

export interface EntrySummary {
  game: string;
  player: string;
  /** What the reader is asked to do, or how the entry placed. */
  call?: string;
  /** True when `call` is a place. */
  placed?: boolean;
  prompt?: string;
  title?: string;
  lines: string[];
  choices?: string[];
  caption?: string;
  /** How it was judged and when. */
  foot: string;
  scene: Scene | null;
}

const MOST_LINES = 12;

/** `e` is the entry as anyone sees it. */
export function summarizeEntry(game: string, e: SharedEntry): EntrySummary {
  // A picture in a chat never gives away what the page holds back.
  const shown = previewOf(e.entry);
  const p = partsOf(shown);
  const place = e.place && sharedStanding(e.place.rank, e.place.total);
  const split = e.board.votes.style === 'split';
  const ask = e.playable ? 'Give it a try' : split ? 'Which would you pick?' : undefined;
  const body = [...(p.text ? p.text.split('\n') : []), ...(p.lines ?? [])].filter((l) => l.trim());
  const judged = e.votes && !split && !e.playable ? verdict(e.board, e.sum ?? 0, e.votes) : '';
  return {
    game,
    player: e.name,
    ...(ask ? { call: ask } : place ? { call: place, placed: true } : {}),
    prompt: entryLine(e.round.prompt) || undefined,
    title: p.title,
    lines: body.slice(0, MOST_LINES),
    choices: p.choices?.slice(0, 2),
    caption: p.caption || p.tags?.join(' · ') || undefined,
    foot: [ask ? place : '', judged, span(e.board.period, e.day)].filter(Boolean).join(' · '),
    scene: pictureOf(shown),
  };
}

export function entryWording(e: EntrySummary) {
  const said = [e.title, e.lines.join(' / ') || e.choices?.join(' or ') || e.caption]
    .filter(Boolean)
    .join(': ');
  const lead = said || e.prompt || e.scene?.label || e.foot;
  return {
    title: clip(`${e.player}'s entry in ${e.game}`, 60),
    description: clip([e.call, lead].filter(Boolean).join(' · '), 120),
  };
}
