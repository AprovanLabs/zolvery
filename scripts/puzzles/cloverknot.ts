// Builds Cloverknot's word list and the words a patch starts with.
import { LETTERS } from '../../games/cloverknot/patch';
import { gatherWords, writeWordList } from './wordlist';

// Friendly five-letter words that are easy to build on.
const STARTERS =
  `acorn apple basil beach berry birch bloom bread brook cabin canoe cedar chalk charm cider
cliff cloud coral crane creek daisy delta dream eagle earth ember fable ferns field flame
flute frost gleam goose grain grape grove heron honey koala ladle lemon lilac linen lodge
mango maple marsh melon minty moose mossy noble oasis ocean olive onion orbit otter paint
panda peach pearl pecan petal piano plume poppy prism raven ridge river robin salad
salsa sandy satin shell shore slate snail solar spice spoon sprig stone stork storm straw
sugar sunny swirl table thyme tidal tiger toast trail tulip twine vapor viola wagon whale
wheat yacht`.split(/\s+/);

const { common } = gatherWords({ letters: LETTERS });
const known = new Set(common);
const starters = STARTERS.filter((w) => known.has(w));
console.log(`${starters.length} starting words`);
writeWordList('cloverknot', {
  letters: LETTERS,
  about: 'The starting words in `starters.txt` were chosen for this game from the same list.',
  extra: { 'starters.txt': `${starters.join(' ')}\n` },
});
