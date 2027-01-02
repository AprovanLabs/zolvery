// Writes the boards Marble Detour ships: pnpm puzzles marble-detour [--yes] [--count N]
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { chance, deriveSeed } from 'zolvery/runtime';
import { pack } from '../../games/marble-detour/course';
import { make, more } from './marble-detour';

const NAMES = [
  'Attic Stairs',
  'Clockwork Lane',
  'Kettle Hill',
  'Paper Moon',
  'Bramble Steps',
  'Tin Whistle',
  'Orchard Drop',
  'Copper Kink',
  'Lazy Switchback',
  'Pebble Creek',
  'Windmill Yard',
  'Lantern Loft',
  'Crooked Chimney',
  'Saucer Shelf',
  'Fern Gully',
  'Button Box',
  'Rain Barrel',
  'Thimble Tower',
  'Maple Bend',
  'Toy Cupboard',
  'Harbor Steps',
  'Mossy Well',
  'Ribbon Road',
  'Acorn Alley',
  'Teapot Terrace',
  'Spool Street',
  'Clover Climb',
  'Biscuit Tin',
  'Lighthouse Leap',
  'Quilt Corner',
  'Pinecone Pass',
  'Weathervane',
  'Sugar Bowl',
  'Garden Gate',
  'Pocket Watch',
  'Willow Way',
  'Honeycomb',
  'Kite String',
  'Mantelpiece',
  'Cobble Court',
  'Bluebell Bank',
  'Snail Trail',
  'Music Box',
  'Hayloft Hop',
  'Dandelion Drift',
  'Brass Banister',
  'Puddle Jump',
  'Juniper Jig',
  'Seesaw Square',
  'Treetop Tumble',
  'Cider Press',
  'Boathouse',
  'Chalk Cliff',
  'Waffle Iron',
  'Sundial',
  'Cricket Cage',
  'Tulip Turn',
  'Gingerbread Row',
  'Otter Slide',
  'Starling Roost',
  'Plum Pudding',
  'Wagon Wheel',
  'Inkwell',
  'Cuckoo Clock',
  'Snow Globe',
  'Lemon Grove',
  'Bookbinder',
  'Duck Pond',
  'Pepper Mill',
  'Firefly Field',
  'Rocking Chair',
  'Salt Marsh',
  'Walnut Shell',
  'Spinning Top',
  'Rope Bridge',
  'Pantry Shelf',
  'Hedge Maze',
  'Carousel',
  'Sandcastle',
  'Rain Gutter',
  'Birdhouse',
  'Pretzel Path',
  'Gumball Globe',
  'Treehouse',
  'Trolley Line',
  'Umbrella Stand',
  'Jigsaw Table',
  'Meadow Lark',
  'Pickle Jar',
  'Sky Lantern',
  'Hopscotch',
  'Fiddle Case',
  'Berry Patch',
  'Tool Shed',
  'Moon Gate',
  'Canoe Dock',
  'Pin Cushion',
  'Kettle Drum',
  'Chess Attic',
  'Daisy Chain',
  'Water Wheel',
  'Lunch Pail',
  'Kite Loft',
  'Pebble Beach',
  'Bunk Bed',
  'Toy Train',
  'Apple Cart',
  'Seaside Pier',
  'Greenhouse',
  'Skipping Rope',
  'Cork Board',
  'Hammock',
  'Bakery Window',
  'Squirrel Run',
  'Post Office',
  'Picnic Hill',
  'Yo-Yo String',
  'Stairwell',
  'Lily Pad',
  'Compass Rose',
];

const at = process.argv.indexOf('--count');
const trial = at < 0 ? 0 : Number(process.argv[at + 1]);
const count = trial || NAMES.length;
const r = chance(await deriveSeed('zolvery-puzzles', 'marble-detour'));
const lines: string[] = [];
let tries = 0;
const began = Date.now();
const file = resolve('games/marble-detour/boards.txt');
while (lines.length < count) {
  tries++;
  const d = make(r, lines.length % 8);
  if (!d) continue;
  d.course.name = NAMES[lines.length % NAMES.length];
  lines.push(
    pack(more(d, chance(await deriveSeed('zolvery-puzzles', 'marble-detour', d.course.name)))),
  );
  if (trial) console.log(lines.at(-1));
}
console.log(`${count} boards in ${tries} tries, ${Date.now() - began} ms`);
if (!trial && process.argv.includes('--yes')) {
  writeFileSync(file, `${lines.join('\n')}\n`);
  console.log(`Wrote ${file}`);
} else console.log(trial ? 'Trial run. Nothing written.' : `Dry run. Add --yes to write ${file}`);
