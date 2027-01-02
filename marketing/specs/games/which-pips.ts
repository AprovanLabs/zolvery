import { video, type Take } from 'kit';
import { counted, ruleOf, sayRule, score } from 'repo/games/which-pips/grammar';
import { read } from 'repo/games/which-pips/rules';
import { bank, finish, staged } from './shared/jan1-puzzles';

/** Shows the last row to score. Marks the dice that count, types the score, and reveals the rule. */
function riddle(content: string): Take {
  const p = read(content), rule = ruleOf(p.rule)!, n = p.shown.length;
  const [a, b, answer] = p.tests.map((d) => score(rule, d));
  const lit = counted(rule.which, p.tests[2]);
  // Only the row being asked about stays once the rule is out, so the rows hold still.
  const css = `.p-bar,.p-rule,.p-head,.p-controls,.p-pad,.pips > :last-child{display:none!important}
    .p-sheet > li:nth-child(${n + 1}),.p-sheet > li:nth-child(${n + 2}){display:none!important}`;
  return {
    open: staged(content, [], { w: 400, h: 700, css, replay: [a, b].map((x) => ({ seat: 0, move: ['guess', x] })) }),
    crop: ['.p-sheet', '.p-test'], pad: 14,
    async setup(c) { await c.skip(800); },
    async play(c) {
      await c.rec(0.2);
      for (const [i, on] of lit.entries()) if (on) { await c.click(c.loc('.p-test .p-dice > *').nth(i)); await c.rec(0.25); }
      await c.fev(() => (document.activeElement as any)?.blur?.());
      for (const d of String(answer)) { await c.key(d); await c.rec(0.3); }
      await c.rec(0.2);
      c.mark('score');
      await c.key('Enter');
      await finish(c, 3.2);
    },
  };
}

export default video({
  hook: 'Figure out how these rows of dice are scored',
  caption: 'Each secret rule picks some of the dice in a row and scores them. Three wrong answers end the puzzle.',
  takes: {
    a: riddle('26315 62641 55342 / 43626 61253 26466 = count.f6'),
    b: riddle('21534 53142 41256 / 24153 61523 32145 = add.ends'),
  },
  parts: [
    { take: 'a', say: 'What does the bottom row score?', cap: '3, one point for each six in the row' },
    { take: 'b', head: 'Each score here is the sum of two dice', say: 'What does this row score?', cap: '8, the sum of the two end dice' },
  ],
  find: {
    // Stored riddles for one rule, such as `add.twin`, with their scores.
    rule(_: any, id = 'add.twin') {
      for (const line of bank('which-pips')) {
        const p = read(line);
        if (p.rule !== id) continue;
        const r = ruleOf(id)!;
        console.log(line, '|', sayRule(r), [...p.shown, ...p.tests].map((d) => score(r, d)).join(' '));
      }
    },
  },
});
