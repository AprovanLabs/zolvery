// Tells words that could be meant for a game from talk in the room.
import { inDigits, numberAt, plainWords, SOUNDS } from './words';

const set = (t: string) => new Set(t.trim().split(/\s+/));

/** Everyday words that say little about a game, even when its text has them. */
const COMMON = set(`
a about actually after again against all almost alright already always am an and any anybody
anyone anything anyway are aren't around as at away be because been before being bit both but
by came can can't cannot come comes coming could couldn't did didn't do does doesn't doing
don't dude each either else enough even ever every everybody everyone everything far few for
from get gets getting give given gives goes going gone gonna good got guy guys had has hasn't
have haven't having he he'd he'll he's hello her here here's hers herself hey hi him himself
his how how's i i'd i'll i'm i've if in instead into is isn't it it'd it'll it's its itself
just kind knew know let let's like likes look looking looks lot lots made make makes man many
may maybe me mean means meant might mine more most much must my myself need needs never no
nobody nor not nothing now of off oh ok okay on once ones only onto ooh or other others our
ours out over own people per person please pretty quite rather really said same say says see
seen shall she she'd she'll she's should shouldn't since so some somebody someone something
soon sorry still stuff such sure tell than thank thanks that that'll that's the their theirs
them themselves then there there's these they they'd they'll they're they've thing things
think this those though thought through till time to today together told tomorrow tonight too
toward towards tried tries try trying uh ugh um until upon us use used uses using very via
want wanted wants was wasn't way we we'd we'll we're we've well went were weren't what what's
whatever when where where's whether which while who who's whom whose why will with within
without won't would wouldn't yeah yep yes yet you you'd you'll you're you've your yours
yourself er erm hmm huh ah go leave leaves open opens opened show shows took home long reach reaches under free stay run ran found find finds best wait waiting waits happen happened
`);

/** Words players use for moves in many games, whatever the game calls them. */
const PLAY = set(`
move moving play put take drop place pick choose select push pull slide shift nudge scoot
advance toss throw chuck ditch discard draw deal roll reroll shake keep hold lock bank cash
pass skip fold call raise bet bid hit stand double split check challenge bluff liar doubt
accept decline reject refuse agree approve deny vote accuse attack capture defend block
protect build buy sell trade swap exchange steal collect claim submit confirm enter reveal
flip rotate spin jump hop castle promote resign concede surrender forfeit undo reset restart
clear erase wipe hint clue tip solve continue proceed start begin finish end done send trust
gimme
left right top bottom middle center centre upper lower leftmost rightmost topmost corner edge
side row column col diagonal diagonally forward forwards backward backwards ahead behind
front across above below north south east west clockwise counterclockwise
up down back next last previous higher bigger smaller biggest smallest highest lowest
cheapest largest fewest
card piece tile token pawn knight bishop rook queen king jack ace deuce spade club heart
diamond trump die dice board square cell space spot pile deck stack hand turn game round
point score opponent
`);

/** Ways of asking for something that name nothing in particular. */
const ASKS =
  /\b(go(ing)? with|give me|i'?ll have|i want the|i choose|use the|get (a|the|another) (new|other))\b/;

/** The root of a word, so "spades" meets "spade" and "moving" meets "move". */
function root(w: string): string {
  let r = w.replace(/'s$/, '').replace(/'/g, '');
  if (r.length > 4 && r.endsWith('ies')) r = `${r.slice(0, -3)}y`;
  else if (r.length > 5 && r.endsWith('ing')) r = r.slice(0, -3);
  else if (r.length > 4 && r.endsWith('ed')) r = r.slice(0, -2);
  else if (r.length > 3 && r.endsWith('s') && !r.endsWith('ss')) r = r.slice(0, -1);
  if (r.length > 3 && r.endsWith('e')) r = r.slice(0, -1);
  if (r.length > 3 && r.at(-1) === r.at(-2)) r = r.slice(0, -1);
  return r;
}
const PLAYS = new Set([...PLAY].map(root));

const wordsIn = (t: string) => inDigits(t.replace(/(\d),(\d{3})/g, '$1$2'));

/** The words of a game's text that a player might say back. */
export function gameWords(texts: Iterable<string>): Set<string> {
  const out = new Set<string>();
  for (const t of texts)
    for (const w of wordsIn(t))
      if (w.length > 1 && !COMMON.has(w) && !/^\d+$/.test(w)) out.add(root(w));
  return out;
}

/**
 * Whether `heard` could be meant for the game whose `gameWords()` these are.
 * Numbers, common words for moves, and the game's own words all count.
 */
export function mentionsGame(heard: string, words: ReadonlySet<string>): boolean {
  if (ASKS.test(plainWords(heard))) return true;
  const said = wordsIn(heard);
  return said.some((w, i) => {
    // "One" is as often a pronoun as a number.
    if (w === '1') return said.length <= 3 || i === said.length - 1 || /\b(1|first)\b/i.test(heard);
    if (/\d/.test(w)) return true;
    if (COMMON.has(w)) return false;
    const r = root(w);
    return PLAYS.has(r) || words.has(r);
  });
}

/** Words that may surround a number said on purpose. */
const AROUND = set(`
um uh er erm hmm oh ah well so ok okay alright please just maybe perhaps probably about around
roughly approximately i i'm i'll i'd we let's think guess say go going with for wanna want to
would like try enter type bid bet stake wager raise choose pick take put in my the a an is it
it's be was answer number code year final of and make that thanks
`);
/** Words that introduce an entry on purpose. */
const MEANT =
  /\b(try|guess|enter|type|spell|answer|word|claim|submit|play|go with|going with|i think|i'?m thinking|i believe|i reckon|how about|what about)\b/;

/**
 * Whether an entry could be stray talk: a number inside other words, as in
 * "I'll be there in five minutes", or a word said with nothing to introduce
 * it. `own` is what the action taking the entry is called.
 */
export function strayEntry(heard: string, number: boolean, own = ''): boolean {
  const h = plainWords(heard.replace(/(\d),(\d{3})/g, '$1$2'));
  if (!number) return !MEANT.test(h.replace(/\s*\S+$/, ''));
  const mine = new Set(plainWords(own).split(' ').map(root));
  const w = h.split(' ').filter(Boolean);
  for (let i = 0; i < w.length; i++) {
    const n = numberAt(w, i);
    if (n) i = n.end - 1;
    else if (!AROUND.has(w[i]) && !Object.hasOwn(SOUNDS, w[i]) && !mine.has(root(w[i])))
      return true;
  }
  return false;
}
