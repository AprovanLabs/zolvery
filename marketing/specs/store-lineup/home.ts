// The home page of the 1.1 iOS app's Games tab, shared by the iPhone and iPad sets.
import type { Shelves } from 'zolvery/browse';
import { homeScene } from 'kit';

const WORDS = ['word-building', 'crosswords', 'word-guessing', 'word-links'];
const TAGS = [...WORDS, 'deduction', 'territory', 'capture', 'geography', 'planning', 'paths', 'grid-logic', 'race', 'solitaire', 'trick-taking', 'aiming'];
const liked = (s: Shelves, from: number, to: number, tags = TAGS) => s.spots.slice(from, to).filter((x) => tags.includes(x.tag)).length;

/** Home with `first` leading its lists, on a day that opens on Crossword and features word games among varied collections. */
export const home = (first: string[]) => homeScene({ first, score: (s) => (s.lead?.slug === 'crossword' ? 6 : 0) + (liked(s, 0, 2, WORDS) ? 3 : 0) + 2 * liked(s, 0, 3) + liked(s, 3, 6) });
