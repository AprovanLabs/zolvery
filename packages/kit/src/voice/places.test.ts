import { describe, expect, it } from 'vitest';
import {
  hideNames,
  inDigits,
  placesIn,
  shortlist,
  spokenGridMove,
  spokenPicks,
  spokenPlaces,
  trimFacts,
} from '.';

describe('names', () => {
  const told = ['Player 1', 'Player 2', 'Player 3', 'Player 4'];
  const bots = ['You', 'Bot 1', 'Bot 2', 'Bot 3'];
  const hide = (t: string, names = bots, game: string[] = []) => hideNames(t, names, told, 0, game);

  it('swaps numbered names however they are said', () => {
    expect(hide('I vote for Bot 2')).toBe('I vote for Player 3');
    expect(hide("doubt bot three's pair")).toBe("doubt Player 4's pair");
    expect(hide('accuse the second bot')).toBe('accuse Player 3');
    expect(hide('trust bot number one')).toBe('trust Player 2');
    expect(hide('bot2')).toBe('Player 3');
    expect(hide('the bot', ['You', 'Bot'])).toBe('the Player 2');
  });

  it("swaps people's names and keeps the rest", () => {
    const names = ['Sam', 'Zoë Park', 'Jonah', 'Red'];
    expect(hide('vote for zoe, not Jonah!', names)).toBe('vote for Player 2, not Player 3!');
    expect(hide("take Jonah's card for Sam", names)).toBe("take Player 3's card for you");
    expect(hide("that's Sam's", names)).toBe("that's your");
    expect(hide('play the red card', names)).toBe('play the red card');
    expect(hide('play the hawk', ['You', 'Hawk'], ['Claim a Hawk'])).toBe('play the hawk');
    expect(hide('vote for Player 2', told)).toBe('vote for Player 2');
  });
});

const board = (n = 6) => {
  const out: { label: string; facts: string[]; aliases?: string[] }[] = [
    { label: 'Take a hint', facts: ['fills in one number'] },
  ];
  for (let r = 1; r <= n; r++)
    for (let c = 1; c <= n; c++)
      for (let d = 1; d <= n; d++)
        out.push({
          label: `Put ${d} in row ${r}, column ${c}`,
          facts: [`Row ${r}, column ${c}, empty`, `row ${r} from top, column ${c} from left`],
        });
  out.push({ label: 'Clear 2 from row 1, column 1', facts: [], aliases: ['erase'] });
  return out;
};
const read = (t: string, list: { label: string; aliases?: string[] }[] = board()) => {
  const r = spokenGridMove(t, list);
  if (!r) return null;
  if (r.kind === 'go') return list[r.pick].label;
  if (r.kind === 'ask') return r.options.map((i) => list[i].label);
  return r.kind;
};

describe('places', () => {
  it('reads rows and columns in order', () => {
    const at = (t: string) => placesIn(t).places.map((p) => `${p.row},${p.col}`);
    expect(at('row 1 column 7 to row 7, column 1')).toEqual(['1,7', '7,1']);
    expect(at('column three of row two')).toEqual(['2,3']);
    expect(at('the second row, 4th column')).toEqual(['2,4']);
    expect(at('r4c5')).toEqual(['4,5']);
    expect(at('row to column for')).toEqual(['2,4']);
    expect(inDigits('twenty one and the fifth')).toEqual(['21', 'and', 'the', '5']);
  });

  it('finds the move that fills a cell', () => {
    const want = 'Put 5 in row 2, column 6';
    for (const t of [
      '5 in row 2, column 6',
      'put five in row two column six',
      'row 2 column 6 should be 5',
      'I think 5 goes in column 6 row 2',
      '5 in the second row, sixth column',
      'r2c6 5',
      'change the 3 in row 2 column 6 to 5',
    ])
      expect(read(t)).toBe(want);
    expect(read('erase row 1 column 1')).toBe('Clear 2 from row 1, column 1');
    expect(read('row 2 column 6')).toBe('more');
    expect(read('put 9 in row 2 column 6')).toBe('miss');
    expect(read('pencil in 5 as a note in row 2 column 6')).toBeNull();
    expect(read('give me a hint')).toBeNull();
  });

  it('tells apart other moves at one place', () => {
    const list = [
      'Place a star in row 1, column 1',
      'Cross out row 1, column 1',
      'Jump from row 2, column 2 to row 4, column 2',
    ].map((label) => ({ label }));
    expect(read('star at row 1 column 1', list)).toBe(list[0].label);
    expect(read('cross out row one column one', list)).toBe(list[1].label);
    expect(read('row 1 column 1', list)).toEqual([list[0].label, list[1].label]);
    expect(read('row 2 column 2 to row 4 column 2', list)).toBe(list[2].label);
  });

  it('picks cells by their places', () => {
    const items = ['B, row 1, column 7', 'C, row 7, column 1', 'N, row 6, column 7'].map(
      (label) => ({ label }),
    );
    expect(spokenPlaces('row 1 column 7 to row 6 column 7', items)).toEqual([0, 2]);
    expect(spokenPlaces('b row 1 column 7 and n row 6 column 7', items)).toEqual([0, 2]);
    expect(
      spokenPlaces('I found gazelle from row 1 column 7 to row 6 column 7', items, [], 2),
    ).toEqual([0, 2]);
    expect(spokenPlaces("don't take row 1 column 7", items)).toBeNull();
  });

  it('understands giving things away', () => {
    const items = ['Three of clubs', 'Four of hearts', 'Ten of diamonds'].map((label) => ({
      label,
    }));
    expect(
      spokenPicks('give away the three of clubs and the four of hearts', items, ['Pass two cards']),
    ).toEqual([0, 1]);
    expect(spokenPicks('get rid of the ten of diamonds', items, ['Pass two cards'])).toEqual([2]);
  });
});

describe('short lists', () => {
  const list = board();
  const sent = (t: string) => shortlist(list, t)!.map((i) => list[i].label);

  it('keeps tools and the moves pointed at', () => {
    const corner = sent('put 4 in the bottom right corner');
    expect(corner).toContain('Take a hint');
    expect(corner).toContain('Put 4 in row 6, column 6');
    expect(corner).not.toContain('Put 4 in row 1, column 1');
    expect(corner.length).toBeLessThan(30);
    expect(sent('three somewhere in row five')).toContain('Put 3 in row 5, column 2');
    expect(sent('can you give me a hint')).toEqual(['Take a hint', 'Clear 2 from row 1, column 1']);
    expect(sent('are my numbers right')).toHaveLength(2);
  });

  it('leaves small lists alone and drops repeated facts', () => {
    expect(shortlist(list.slice(0, 20), 'hint')).toBeNull();
    expect(
      trimFacts('Put 3 in row 1, column 2', [
        'to Row 1, column 2, empty',
        'row 1 from top, column 2 from left',
        'region 4',
        '3 cells add up to 14',
        'top edge, left',
      ]),
    ).toEqual(['3 cells add up to 14', 'top edge, left']);
  });
});
