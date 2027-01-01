import { fileURLToPath } from 'node:url';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { buildKit, frameKit } from '../compile';
import { defineGame } from '../core';
import { miniBouts, miniShed, miniShedRecap } from '../mini/bouts';
import { type Bout, beatsAttack } from '../play/bouts';
import { deck, type PlayingCard } from '../play/cards';
import { describeMini, miniFrame, miniGaps, showMini } from '../runtime';
import { directRules } from '../runtime/rules';
import { Bouts, ShedRecap, shedEmpty, shedSeats, useBoutPick, useBoutRound } from './bouts';

const can = (c: PlayingCard, a: PlayingCard) => beatsAttack(c, a, { trump: 'H' });
const bouts: Bout[] = [
  { attack: '7S', defense: '8S', by: 1, foe: 0 },
  { attack: '7D', by: 1 },
  { attack: '9S', by: 2 },
];

it('draws each attack with its defense', () => {
  const html = renderToStaticMarkup(
    <Bouts bouts={bouts} most={6} onPick={() => {}} target={(i) => i === 2} tags />,
  );
  expect(html.match(/class="z-bout"/g)).toHaveLength(3);
  expect(html).toContain('data-drop="bout2"');
  expect(html).not.toContain('data-drop="bout1"');
  expect(html).toContain(', beats ');
  expect(html).toContain('--z-bout-rows:2');
});

it('draws a hidden defense and an empty table', () => {
  expect(renderToStaticMarkup(<Bouts bouts={[{ attack: null, hidden: true }]} />)).toContain(
    'data-down',
  );
  expect(renderToStaticMarkup(<Bouts bouts={[]} empty="Nothing yet" />)).toContain('Nothing yet');
  const reply = renderToStaticMarkup(
    <Bouts layout="reply" bouts={[{ attack: '9S', defense: '7S', by: 1 }]} />,
  );
  expect(reply.indexOf('z-bout-defense')).toBeLessThan(reply.indexOf('z-bout-attack'));
});

it('keeps the latest attacks and shows a known hidden card', () => {
  const html = renderToStaticMarkup(
    <Bouts
      layout="reply-across"
      most={2}
      latest
      mark={(i) => i === 2}
      bouts={[
        { attack: '7S', defense: '6S' },
        { attack: '8S', defense: '6S', hidden: true },
        { attack: '9S', hidden: true },
      ]}
    />,
  );
  expect(html.match(/class="z-bout"/g)).toHaveLength(2);
  expect(html).not.toContain('data-card="7S"');
  expect(html).toContain('data-card="6S#1"');
  expect(html).toContain('data-veiled');
  expect(html).toContain('data-down');
  expect(html).toContain('data-marked');
});

it('offers a defense and the attack after it in mini mode', () => {
  const t = miniBouts<string>(
    { myTurn: true, result: null },
    {
      hand: ['a', 'a', 'b'],
      bouts: [],
      reply: true,
      face: (c) => ({ label: c }),
      name: (c) => c,
      follow: (c, n) => (c === 'a' ? ['play', [c, n]] : null),
    },
  );
  expect(t.moves).toMatchObject([
    { from: 'hand:0', to: 'hand:1', move: ['play', ['a', 'a']] },
    { from: 'hand:0', to: 'hand:2', move: ['play', ['a', 'b']] },
  ]);
});

it('plays a card with one target and holds one with several', () => {
  const played: [string, number][] = [];
  const other: string[] = [];
  let pick!: ReturnType<typeof useBoutPick<PlayingCard>>;
  const Probe = () => {
    pick = useBoutPick(bouts, can, (c, i) => played.push([c, i]), true, {
      can: (c) => c === '6C' || c === '8D',
      play: (c) => other.push(c),
    });
    const round = useBoutRound(bouts, null, null);
    expect(round.busy).toBe(false);
    return <Bouts {...round.table} {...pick.table} />;
  };
  renderToStaticMarkup(<Probe />);
  expect(pick.can('6H')).toBe(true);
  expect(pick.can('6C')).toBe(false);
  pick.press('TS');
  pick.press('6H');
  pick.press('6C');
  pick.press('8D');
  expect(played).toEqual([['TS', 2]]);
  expect(other).toEqual(['6C']);
  expect(pick.hand.drop!.accepts!('TS', 'bout1', 0)).toBe(false);
  pick.hand.drop!.onDrop('6H', 'bout1', 0);
  expect(played[1]).toEqual(['6H', 1]);
});

it('shows who went out', () => {
  const s = shedSeats([0, 4, 1], [0], { loser: 1 });
  expect(s.notes).toEqual(['out', 'last', 'card']);
  expect(s.scores[1]).toBe(4);
  expect(shedEmpty([0], 0)).toBe('You got out 1st');
  expect(shedEmpty([0], 1)).toBe('No cards left');
  const html = renderToStaticMarkup(
    <ShedRecap out={[0]} hands={[[], ['AS', 'KS']]} title="Over" />,
  );
  expect(html).toContain('2 left');
});

it('offers attacks and defenses in mini mode', async () => {
  const game = defineGame({
    name: 'Bouts',
    seats: [3, 3],
    setup: () => ({ n: 0 }),
    turn: () => 0,
    moves: { beat: () => {}, hit: () => {} },
    end: () => null,
  });
  const hand: PlayingCard[] = ['TS', '6H', ...deck().filter((c) => c !== 'TS' && c !== '6H')];
  const rules = directRules(game, undefined, undefined, undefined, {
    view: (_, ctx) => {
      const t = miniBouts(ctx, {
        hand,
        bouts,
        can,
        defend: (c, i) => ['beat', [c, i]],
        attack: (c) => (c === '6C' || c === 'TS' ? ['hit', c] : null),
        choice: 'Pass on',
        tags: true,
        most: 6,
      });
      return {
        ...t,
        a11y: 'Two attacks stand',
        parts: [miniShed(ctx, [5, 0, 3], [1], { turn: 2 }), ...t.parts],
      };
    },
  });
  const m = await rules.call('describe', {});
  const names = ['Ann', 'Bo', 'Cy'];
  const match = await rules.call('start', {
    seed: 'ab'.repeat(32),
    day: '2027-01-01',
    seats: names.map((name) => ({ name, bot: null })),
  });
  const f = miniFrame(m, match, 0, await showMini(rules, m, match, 0), {});
  expect(miniGaps(f)).toEqual([]);
  const said = describeMini(f, { names }).actions.map((a) => a.label);
  expect(said.some((l) => /^Beat the .* with the /.test(l))).toBe(true);
  expect(said.some((l) => l.startsWith('Attack with the '))).toBe(true);
});

it('sums up the end in mini mode', () => {
  const ctx = { me: 0, result: { winners: [1] } };
  const v = miniShedRecap<PlayingCard>(ctx, [['AS', 'KS'], [], []], [1, 2]);
  expect(v.prompt).toBe('{1} got out first');
  expect(v.parts).toHaveLength(2);
  expect(miniShedRecap({ me: 0, result: { winners: [] } }, [[], []], [0, 1]).parts).toHaveLength(1);
});

it('brings its styles into a game frame', async () => {
  const kit = await buildKit(fileURLToPath(new URL('..', import.meta.url)));
  const css = (name: string) => frameKit(kit.frame, { names: [name], classes: [] }).css;
  expect(css('Bouts')).toContain('.z-bout-grid');
  expect(css('BoutActions')).toContain('.z-bout-actions');
  expect(css('ShedRecap')).toContain('.z-shed-recap');
  expect(css('shedSeats')).toContain('.z-shed-out');
}, 30_000);
