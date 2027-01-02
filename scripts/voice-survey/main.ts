// Reports, for each game, how many of its voice moves `locate()` finds on the board.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { coordMemory, coordsOf, locate } from 'zolvery/locate';
import { describeMini } from 'zolvery/runtime';
import { type Collected, collect } from './collect';

/** Share of moves that counts a game as covered. */
const COVERED = 0.8;

function measure(g: Collected, show: boolean) {
  let moves = 0;
  let found = 0;
  const lines = new Set<string>();
  const memory = coordMemory();
  let labels = '';
  for (const s of g.samples) {
    const d = describeMini(s.frame, { names: s.names });
    const drawn = coordsOf(s.frame, d, s.seen, memory).labels;
    if (drawn.length) labels = drawn.map((l) => l.text).join(' ');
    const find = locate(s.frame, d, s.seen);
    const things = new Map(d.groups.flatMap((p) => p.things.map((t) => [t.target, t.label])));
    for (const a of d.actions) {
      if (a.kind === 'open') continue;
      // Each item of a pick is chosen on its own.
      for (const targets of a.kind === 'pick' ? a.targets.map((t) => [t]) : [a.targets]) {
        const r = find(a, targets);
        moves++;
        if (r) found++;
        if (!show) continue;
        const what = a.kind === 'pick' ? (things.get(targets[0]) ?? a.label) : a.label;
        const where = r
          ? r.at
              .map((u) =>
                u
                  .map((i) => {
                    const x = s.seen.spots[i];
                    return x.label || `${x.kind} ${x.id}`;
                  })
                  .join(' + '),
              )
              .join(r.travels ? ' -> ' : ', ')
          : '(nothing)';
        lines.add(`    ${what}  =>  ${where}`);
      }
    }
  }
  return { moves, found, labels, lines: [...lines] };
}

export async function main(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      show: { type: 'boolean' },
      save: { type: 'string' },
      from: { type: 'string' },
      turns: { type: 'string', default: '4' },
    },
  });
  let all: Collected[] = [];
  if (values.from) {
    all = (JSON.parse(readFileSync(values.from, 'utf8')) as Collected[]).filter(
      (g) => !positionals.length || positionals.includes(g.slug),
    );
  } else {
    await collect('dist', positionals, Number(values.turns) || 4, (c) => {
      all.push(c);
      process.stderr.write('.');
    });
    process.stderr.write('\n');
  }
  all.sort((a, b) => a.slug.localeCompare(b.slug));
  if (values.save) writeFileSync(values.save, JSON.stringify(all));

  const sum = { covered: 0, some: 0, none: 0, skipped: 0, moves: 0, found: 0 };
  for (const g of all) {
    const { moves, found, labels, lines } = measure(g, !!values.show);
    if (!moves) {
      sum.skipped++;
      console.log(`${g.slug.padEnd(28)} ${g.error ?? 'no moves sampled'}`);
      continue;
    }
    sum.moves += moves;
    sum.found += found;
    if (found / moves >= COVERED) sum.covered++;
    else if (found) sum.some++;
    else sum.none++;
    const share = `${Math.round((100 * found) / moves)}%`.padStart(5);
    console.log(`${g.slug.padEnd(28)} ${share}  ${found}/${moves}${labels ? '  labeled' : ''}`);
    if (values.show && labels) console.log(`    labels: ${labels}`);
    for (const l of lines) console.log(l);
  }
  const n = sum.covered + sum.some + sum.none;
  console.log(
    `\n${n} games: ${sum.covered} with ${COVERED * 100}% or more of moves found, ${sum.some} with fewer, ${sum.none} with none.` +
      (sum.skipped ? ` ${sum.skipped} skipped.` : ''),
  );
  console.log(`${sum.found} of ${sum.moves} moves found.`);
}
