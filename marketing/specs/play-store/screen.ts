// The phone screen every Google Play capture is recorded on.
import { app } from 'kit';

// Fits the space under a headline on a 1080×1920 screenshot.
export const SCREEN = { w: 400, h: 650, dpr: 2.5, touch: true, android: true, left: 505, hide: ['mafia', 'reversi', 'lettered', 'hop'] };
// A taller screen for video, so tall boards such as Hockey's stand upright.
export const TALL = { ...SCREEN, h: 720, dpr: 2.25 };
/** Games that lead the list. */
export const FIRST = ['royal-game-of-ur', 'afterletter', 'hockey', 'klondike-solitaire', 'above-your-eyes', 'sudoku', 'mancala', 'chess', 'cabbage-watch', 'crossword', 'backgammon', 'four-in-a-row', 'bagh-chal', 'yacht-dice', 'hearts', 'gomoku', 'crokinole', 'crowflight', 'basketball', 'checkers', 'nine-mens-morris', 'mini-golf', 'color-claim', 'branch-line'];
export const HOCKEY = { seed: 9, autopilot: 'hard', level: 'medium', seek: { lead: 2.5, min: 20 } };

export const player = (name: string, o = {}) => app.person(name, { ...SCREEN, ...o });
