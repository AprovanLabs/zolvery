// The 1.1 Games tab on iPhone, with the word and logic games of the shared lineup.
import { scenes } from 'kit';
import { home } from '../store-lineup/home';
import { PLAYER } from '../store-lineup/scenes';

const { still, root } = home(['spellfoot', 'sudoku', 'cabbage-watch', 'royal-game-of-ur', 'slybrook', 'gullmarch', 'chess', 'klondike-solitaire', 'mancala', 'backgammon', 'hearts']);
export const takes = scenes({ home: { still, root } }, PLAYER, ['iphone']);
