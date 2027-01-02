// Social card and posts for the Make games campaign.
import { post, side, kick, tag, fitted, col, sized, fitIn, card, frame, arrow, block, code, gname, prompt, grid } from '../../compose/index.mjs';
import { HEADLINE, BUILDER, ACCESS, IDEAS } from './shared.mjs';

export const overview = HEADLINE;

const css = `
.post{gap:30px}
.post .sub{font-size:32px}
.post .foot .muted{font-size:27px}
.gname img{border-radius:0}
.arrow{color:#3059d4}
.step{display:flex;gap:20px;align-items:flex-start}
.step i{font-style:normal;flex:none;width:52px;height:52px;border-radius:50%;background:#3059d4;color:#fff;font-weight:700;font-size:28px;display:grid;place-items:center}
.step b,.say b{display:block;font-size:34px;font-weight:700;letter-spacing:-.03em;line-height:1.15}
.step b{margin-top:6px}
.step span,.say span{display:block;font-size:27px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.3;margin-top:8px;text-wrap:balance}
.q{font-size:24px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.28;text-wrap:pretty}
.well{background:#f1f1f4;border-radius:30px;display:flex;align-items:center;justify-content:center}
.idea{background:#f1f1f4;border-radius:30px;padding:30px 32px;display:flex;flex-direction:column;justify-content:center;gap:12px}
.idea small{font-size:22px;font-weight:700;color:#3059d4}
.idea b{font-size:36px;font-weight:750;letter-spacing:-.03em;line-height:1.1}
.idea span{font-size:27px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.3;text-wrap:pretty}
.entry{background:#fff;border-radius:24px;padding:26px 32px;font-size:32px;font-weight:600;letter-spacing:-.02em;box-shadow:0 2px 0 rgba(24,24,27,.06),0 12px 34px rgba(24,24,27,.12)}
.out{display:flex;align-items:center;gap:26px;background:#fff;border-radius:26px;padding:24px 30px;box-shadow:0 2px 0 rgba(24,24,27,.06),0 12px 34px rgba(24,24,27,.12)}
.out svg{flex:none;width:64px;height:64px;padding:14px;border-radius:50%;background:#18181b;color:#fff}
.out .say span{margin-top:4px}
`;
const page = (o) => post({ foot: `${ACCESS}.`, size: 72, ...o, css: css + (o.css ?? '') });
const beta = (s = 30) => tag(BUILDER, s);
const stack = 'flex-direction:column;gap:22px';
const snug = 'padding:28px';
const step = (n, t, d) => `<div class="step"><i>${n}</i><div><b>${t}</b><span>${d}</span></div></div>`;
const say = (t, d, w) => `<div class="say"${w ? ` style="width:${w}px"` : ''}><b>${t}</b><span>${d}</span></div>`;
const row = (inner, gap = 36) => `<div class="row" style="gap:${gap}px">${inner}</div>`;
const example = (id, still, crop) => `<div style="display:flex;flex-direction:column;gap:14px;min-width:0">
  <div class="well" style="flex:1;min-height:0">${fitIn(still, 430, 250, crop, 18)}</div>
  ${gname(id, undefined, 29)}
  <div class="q" style="margin-top:-6px;height:128px;flex:none">“${prompt(id)}”</div></div>`;
const KINDS = ['Board game', 'Board game', 'Party game', 'Hidden roles', 'Daily puzzle', 'Team up'];
const glyph = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="${d}"/></svg>`;
const outcome = (d, t, s) => `<div class="out">${glyph(d)}${say(t, s)}</div>`;

export const stills = {
  'make-games-social-card': () => side({ w: 1200, h: 630, kicker: beta(22), head: HEADLINE, extra: `<div style="margin:6px 0 2px">${sized('mk-typed', 380, undefined, 22)}</div><p class="sub">${ACCESS}.</p>`, size: 50, left: 580, url: 'zolvery.com',
    css: css + '.side{padding:28px 28px 28px 52px;gap:32px}.side .l{padding:8px 0 4px}.side .hd{gap:16px}.side .sub{font-size:22px}.side .foot .pill{font-size:22px}',
    body: fitted(sized('mk-yard', 470, undefined, 22), '', 'padding:24px') }),

  'post-1-how-it-works': () => page({ kicker: beta(), head: HEADLINE, body: fitted(`
    ${row(`<div style="width:340px">${step(1, 'Describe it', 'Say who plays and what they do.')}</div>` + `<div style="width:500px">${sized('mk-typed', 500, undefined, 26)}</div>`)}
    ${row(`<div style="width:340px">${step(2, 'Play it', 'It usually takes about a minute. Ask for changes in plain words.')}</div>` + `<div class="row" style="width:500px">${sized('mk-b-yard', 320, undefined, 22)}</div>`)}
    ${row(`<div style="width:340px">${step(3, 'Invite friends', 'Play online or pass one screen around.')}</div>` + `<div style="width:500px">${sized('mk-invites', 500, [0, 0, 1, 0.47], 24)}</div>`)}`, 'flex-direction:column;gap:36px', snug) }),

  'post-2-examples': () => page({ kicker: beta(), head: 'What these prompts made', body: grid(2, [
    example('ai-yard-scramble', 'mk-b-yard'), example('ai-honeyline', 'mk-b-bees'),
    example('ai-hedge-hoppers', 'mk-b-pass'), example('ai-brimful', 'mk-b-cup', [0, 0.2, 1, 0.8]),
  ], 'gap:26px 32px') }),

  'post-3-multiplayer': () => page({ kicker: kick('Multiplayer'), head: 'Your game comes with multiplayer', sub: 'Play online, live or with up to three days a turn. Or pass one screen around.', body: fitted(
    row(col(sized('mk-online-a2', 400), "Maya's screen") + col(sized('mk-online-b2', 400), "Theo's screen"), 30) +
    row(sized('mk-b-pass', 230, undefined, 18) + say('Pass and play', 'Take turns on one device, or let the computer fill a seat.', 420), 36), 'flex-direction:column;gap:36px', snug) }),

  'post-4-private': () => page({ kicker: kick('Private games'), head: 'Keep your game among friends', sub: 'Only the people you invite can play it. Up to 25 can join.', body: fitted(
    `<div style="align-self:flex-start">${sized('mk-invites', 600, undefined, 28)}</div>` +
    row(say('Want more players?', 'Submit your game for review to join the public catalog.', 400) + sized('mk-join', 400, undefined, 28), 50), 'flex-direction:column;gap:28px', snug) }),

  'post-5-daily': () => page({ kicker: kick('Daily puzzles'), head: 'Make a puzzle for every day', sub: 'Everyone gets the same puzzle and a place on that day’s leaderboard.', body: fitted(
    row(col(sized('mk-b-bees', 400), 'One day') + col(sized('mk-b-bees2', 400), 'The next day'), 30) +
    col(sized('mk-board', 620), 'Fewest flights'), 'flex-direction:column;gap:32px', snug) }),

  'post-6-entries': () => page({ kicker: kick('Player entries'), head: 'Let players judge each other’s work', sub: 'Zolvery keeps each day’s entries and runs the vote.', body: fitted(
    row(sized('mk-write', 560) + say('Write', 'One answer each, every day or every week.', 260)) +
    row(say('Judge', 'Players pick a favorite. Names stay hidden until results.', 260) + card(frame('mk-vote', 'pick+8'), 'width:560px;border-radius:22px')), 'flex-direction:column;gap:30px', snug) }),

  'post-7-ideas': () => page({ kicker: beta(), head: 'Six game ideas to start from', body: grid(2, IDEAS.map(([name, line], i) => `<div class="idea"><small>${KINDS[i]}</small><b>${name}</b><span>${line}</span></div>`), 'gap:22px') }),

  'post-8-code': () => page({ kicker: kick('For developers'), head: 'Write the rules in one TypeScript file', sub: 'Zolvery supplies the tables, daily puzzles, and leaderboards.', body: fitted(
    block(code('marketing/specs/make-games/runs/ai-honeyline/game.tsx', 132, 146, { title: 'game.tsx', label: 'TypeScript', size: 19 }), 960, 28) +
    row(say('The game it runs', 'You can also remix a game from the catalog.', 380) + arrow('right', 56) + sized('mk-b-bees', 340), 32), 'flex-direction:column;gap:36px', snug) }),

  // Held until screening covers entries in makers' games.
  'held/post-screening': () => page({ kicker: kick('Content screening'), head: 'Public entries are checked before anyone sees them', size: 66, sub: 'If players write answers in your game, Zolvery screens each one for you.', body: fitted(
    `<div style="display:flex;flex-direction:column;gap:20px;width:780px">
      <div class="entry" style="align-self:center">“Captain Downstairs”</div>
      <div style="align-self:center">${arrow('down', 48)}</div>
      ${outcome('M5 12.5l4.5 4.5L19 7.5', 'Allowed', 'Other players can see it and vote.')}
      ${outcome('M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18', 'Held', 'A moderator looks at it first.')}
      ${outcome('M6 6l12 12M18 6L6 18', 'Refused', 'The player is asked to change it.')}
    </div>`, '', snug) }),
};
