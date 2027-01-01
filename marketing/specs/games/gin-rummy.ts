import { video, type Cap } from 'kit';
import { type Ev, type Shot, press, film, look, span } from './shared/cards';
import * as G from 'repo/games/gin-rummy/rules';

const card = (e: Ev) => `.z-hand [data-card="${e.mv[1]}"]`;
const cfg = {
  seeds: 80, crop: ['.gr-table', '.z-hand'], css: '.z-status,.gr-bar .z-muted{display:none!important}', gap: 0.6,
  act: async (c: Cap, e: Ev) => { if (e.mv[0] !== 'draw') await press(c, card(e), 0.5); },
  tap: (e: Ev, c: Cap) => (e.mv[0] === 'draw' ? c.loc('.z-pile').nth(e.mv[1] === 'stock' ? 0 : 1) : e.mv[0] === 'knock' ? '.gr-acts .z-button' : card(e)),
};
const shot = film(cfg);
const lay = (s: any) => G.layout(s.hands[0]);
const end = { back: 3, win: true, tail: 1.5, gap: 0.45, extra: 70, crop: ['.gr-table', '.z-hand', '.gr-acts'] };
const plain = (e: Ev, n: number) => span(e, n, -n).every((f) => f.mv[0] === 'draw' || f.mv[0] === 'discard');

const shots: Record<string, Shot> = {
  // Take a discard that completes a meld.
  a: { n: 6, gap: 0.5, rate: (e) => {
    if (e.seat || e.mv[0] !== 'draw' || e.mv[1] !== 'pile' || e.a.turns.length < 3) return 0;
    const w = span(e, 6);
    if (!w.length || w[1].mv[0] !== 'discard' || w[3].mv[0] !== 'discard' || w[5].mv[0] !== 'discard') return 0;
    return lay(e.b).melds.length > lay(e.a).melds.length ? lay(e.a).points - lay(w[1].b).points : 0;
  } },
  // Knock.
  b: { ...end, rate: (e) => (e.end && plain(e, 3) && e.b.scored.kind === 'knock' && e.b.scored.laid.length ? e.b.scored.points : 0) },
  // Go gin.
  c: { ...end, rate: (e) => (e.end && plain(e, 3) && e.b.scored.kind === 'gin' ? e.b.scored.points : 0) },
};

export default video({
  hook: 'Fit ten cards into sets and runs',
  caption: 'Two-player Gin Rummy. Knock when your leftover cards add up to 10 or less.',
  takes: { a: shot(shots.a), b: shot(shots.b), c: shot(shots.c) },
  parts: [
    { take: 'a', cap: 'Take their discard to finish a meld' },
    { take: 'b', cap: 'Knock with 10 deadwood or less' },
    { take: 'c', cap: 'Meld every card for gin and 25 extra' },
  ],
  find: { moments: look(cfg, shots) },
});
