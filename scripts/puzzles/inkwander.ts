// Builds Inkwander's word list.
import { LETTERS } from '../../games/inkwander/page';
import { writeWordList } from './wordlist';

writeWordList('inkwander', { letters: LETTERS });
