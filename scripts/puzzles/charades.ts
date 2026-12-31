// Builds games/charades/prompts.txt from the shared party prompts tagged for
// acting and the hand-written ones in charades.txt.
import { type PromptDeck, promptKey } from '../../packages/kit/src/play/party';
import { checkedDecks, partyDecks, readList, writeBank } from './party/source';

const own = new Map(
  readList('scripts/puzzles/charades.txt').map((d) => [
    d.id,
    d.prompts.map((p) => (typeof p === 'string' ? p : p.text)),
  ]),
);
const shared = (...decks: string[]) =>
  partyDecks({ use: 'act', decks }).flatMap((d) => d.prompts as string[]);

// Shared actions that belong with a closer deck.
const EATING =
  /^(Eating|Drinking|Chewing|Peeling|Cracking an egg|Kneading|Chopping|Tossing|Grilling|Flipping|Getting brain)/;
const OUTSIDE =
  /snow|kite|sandcastle|marshmallow|lawn|leaves|plants|tree|Digging a hole|rain|Sledding|Sunbathing|sunscreen|cold water|cannonball|Surfing|Rowing|mountain|tent|campfire|ducks|butterfly|mosquito|hot sand|on ice|Catching a fish/;
const SPORT =
  /jumping jacks|push-ups|weights|Jumping rope|soccer|basketball|bat$|sit-ups|marathon|Bowling|golf|tennis|football|Fencing|arrow|darts|pool|cards|dice|video games|blocks|slide|trampoline|skateboard|swing|Hula hooping|cartwheel/;
const actions = shared('actions');
const pick = (re: RegExp) => actions.filter((a) => re.test(a));

const MYTHS = [
  'Zeus',
  'Poseidon',
  'Cupid',
  'Atlas',
  'Pandora',
  'Hercules',
  'Icarus',
  'Trojan Horse',
  'Minotaur',
  'Medusa',
  'Pegasus',
  'Cyclops',
  'Centaur',
  'Phoenix',
  'Troll',
  'Elf',
  'Gnome',
  'Goblin',
  'Ogre',
  'Fairy',
  'Leprechaun',
  'Mermaid',
  'Dragon',
  'Unicorn',
  'Werewolf',
  'Vampire',
  'Zombie',
  'Ghost',
  'Mummy',
  'Witch',
  'Wizard',
  'Genie',
  'Bigfoot',
  'Yeti',
  'Loch Ness Monster',
  'Headless Horseman',
];
const known = new Set(checkedDecks().flatMap((d) => d.prompts.map((p) => p.text)));
for (const m of MYTHS) if (!known.has(m)) throw new Error(`Unknown myth ${m}`);

const DROP = new Set([
  'Charades',
  'Playing charades',
  'Rapping',
  'Beatboxing',
  'Whistling',
  'Yodeling',
  'Ultimate frisbee',
  'Playing frisbee',
  'Massage therapist',
]);

const deck = (
  id: string,
  name: string,
  hint: string,
  figure: string,
  list: string[],
): PromptDeck => {
  const seen = new Set<string>();
  return {
    id,
    name,
    hint,
    figure,
    prompts: list.filter((p) => {
      const k = promptKey(p);
      if (DROP.has(p) || seen.has(k)) return false;
      seen.add(k);
      return true;
    }),
  };
};
const mine = (id: string) => own.get(id) ?? [];

writeBank('charades', [
  deck('actions', 'Actions', 'Act out doing it', 'bolt', [
    ...actions.filter((a) => !EATING.test(a) && !OUTSIDE.test(a) && !SPORT.test(a)),
    ...shared('clothes'),
  ]),
  deck('everyday', 'Everyday moments', 'Act out this bit of daily life', 'house', mine('everyday')),
  deck('animals', 'Animals', 'Move like the animal', 'cat', [
    ...shared('animals'),
    ...mine('animals'),
  ]),
  deck('jobs', 'Jobs', 'Show what this person does', 'key', shared('jobs')),
  deck('sports', 'Sports and games', 'Act out playing it', 'disc', [
    ...shared('sports', 'toys'),
    ...pick(SPORT),
    ...mine('sports'),
  ]),
  deck('kitchen', 'Food and kitchen', 'Cook it or eat it', 'mushroom', [
    ...shared('food', 'treats'),
    ...pick(EATING),
    ...mine('kitchen'),
  ]),
  deck('outdoors', 'Outdoors', 'Act out the scene', 'tree', [
    ...shared('outdoors'),
    ...pick(OUTSIDE),
    ...mine('outdoors'),
  ]),
  deck('things', 'Things and rides', 'Show how it is used', 'boat', shared('home', 'vehicles')),
  deck('mishaps', 'Little mishaps', 'Act out what went wrong', 'cloud', mine('mishaps')),
  deck('feelings', 'Feelings', 'Show it with your face and body', 'heart', mine('feelings')),
  deck('places', 'Places', 'Show where you are', 'flag', mine('places')),
  deck('characters', 'Make-believe', 'Become this character', 'ghost', [
    ...mine('characters'),
    ...MYTHS,
  ]),
  deck('movies', 'Movies', 'Act out the title or a scene', 'eye', mine('movies')),
  deck('books', 'Books and stories', 'Act out the title or the tale', 'moon', mine('books')),
  deck('sayings', 'Sayings', 'Act out the words as written', 'bulb', mine('sayings')),
]);
