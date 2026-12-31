// Puzzles for All Nine Letters. A line holds the nine-letter word, the center
// letter, the goal, and the everyday words, longest first. Rarer words that
// also count follow a "|".
import { type Random, tilesFor } from 'zolvery';

export const SHORTEST = 4;
export const SIZE = 9;
/** Where the center letter sits in the rack. */
export const CENTER = 4;
export const BONUS = 10;

export interface Hunt {
  center: string;
  goal: number;
  /** Everyday words, the nine-letter word first. */
  common: string[];
  rare: string[];
}

export const points = (word: string) => word.length - 3 + (word.length === SIZE ? BONUS : 0);
export const total = (words: readonly string[]) => words.reduce((n, w) => n + points(w), 0);

const letters = (w: string) => w.split('').sort().join('');
export const sameLetters = (a: string, b: string) => letters(a) === letters(b);

export function parse(text: unknown): Hunt {
  const bad = () => new Error('Write a puzzle like "landscape c 30 dance candle ...|candela ..."');
  if (typeof text !== 'string' || text.length > 2000) throw bad();
  const [main, extra = ''] = text.trim().toLowerCase().split('|');
  const [word, center, g, ...rest] = main.split(/\s+/);
  const goal = Number(g);
  if (!/^[a-z]{9}$/.test(word ?? '') || !/^[a-z]$/.test(center ?? '') || !word.includes(center))
    throw bad();
  const common = [word, ...rest];
  const rare = extra.split(/\s+/).filter(Boolean);
  const all = [...common, ...rare];
  for (const w of all)
    if (!/^[a-z]{4,9}$/.test(w) || !w.includes(center) || !tilesFor(word, w))
      throw new Error(`"${w}" can't be made from ${word} with ${center} in the center`);
  if (new Set(all).size !== all.length) throw new Error('List each word once');
  if (!Number.isInteger(goal) || goal < 1 || goal > total(all))
    throw new Error('The goal must be reachable');
  return { center, goal, common, rare };
}

/** The nine letters in a jumble with the center letter in the middle. */
export function rackFor(h: Hunt, random: Random): string {
  const word = h.common[0];
  const at = word.indexOf(h.center);
  const outer = (word.slice(0, at) + word.slice(at + 1)).split('');
  let rack = word;
  for (let i = 0; i < 10 && rack === word; i++) {
    const o = random.shuffle(outer);
    o.splice(CENTER, 0, h.center);
    rack = o.join('');
  }
  return rack;
}

/** Why a word can't be played, leaving aside whether it is a word. */
export function problem(rack: string, found: readonly string[], word: unknown): string | null {
  if (typeof word !== 'string' || !/^[a-z]+$/.test(word)) return 'Spell a word';
  if (word.length < SHORTEST) return 'Use four letters or more';
  if (word.length > SIZE || !tilesFor(rack, word)) return 'Use only these letters, each once';
  if (!word.includes(rack[CENTER])) return `Every word needs ${rack[CENTER].toUpperCase()}`;
  if (found.includes(word)) return `You already found ${word.toUpperCase()}`;
  return null;
}
