// Social card, trailer thumbnail, posts, and the 1270×760 gallery for the launch set.
import { lazy, pic, frame, COUNT, TAGLINE, SUB, WHERE, chat, msg, link, code, post, side, top, grid, tile, shot, gname, kick, fitted, col, card, icon, phone, arrow, block } from '../../compose/index.mjs';

const S = pic;
const EDGE = [0.012, 0.012, 0.976, 0.976];
// Chosen frames and crops shared by posts and the gallery.
const P = lazy({
  sol: () => S('sol'),
  hockey: () => frame('hockey', 126, [0.02, 0.012, 0.96, 0.6]),
  hockeyGoal: () => frame('hockey', 142, [0.02, 0.012, 0.96, 0.6]),
  hoops: () => frame('basketball2', 128, [0.02, 0.012, 0.96, 0.55]),
  ur: () => S('ur'),
  urHit: () => S('ur-hit'),
  afterTiles: () => S('after', [0, 0.28, 1, 0.54]),
  afterBefore: () => S('after', [0, 0.28, 1, 0.54]),
  afterAfter: () => frame('after', 76, [0, 0.42, 1, 0.4]),
  afterFlip: () => frame('after', 60, [0, 0.42, 1, 0.4]),
  football: () => frame('football', 80, EDGE),
  cabbage: () => S('cabbage', [0.012, 0.112, 0.976, 0.868]),
  crow: () => S('crow-still'),
  crowMap: () => S('crow-still', [0.022, 0.204, 0.956, 0.768]),
  tank: () => S('tank-pre', [0.01, 0.01, 0.98, 0.98]),
  toad: () => frame('toad', 'end'),
  crok: () => S('crok', [0.016, 0.016, 0.968, 0.968]),
  golf: () => S('golf', EDGE),
  party: () => S('party'),
  branch: () => S('branch-still'),
  four: () => S('four-still'),
  shared: () => S('shared2'),
  onlineA: () => S('online-a2', [0, 0, 1, 0.79]),
  onlineB: () => S('online-b2', [0, 0, 1, 0.79]),
  pace: () => S('pace-turn'),
  aiAsk: () => S('ai-prompt'),
  aiBoard: () => S('ai-board', [0, 0.12, 1, 0.88]),
  dailyCrow: () => S('daily-crow'),
  dailyCabbage: () => S('daily-cabbage'),
});
const hist = (g) => S('history-' + g);

const cov = (pos = '50% 0%', o) => ({ cover: true, pos, ...o });
const tight = { pad: 14 };
const stack = 'flex-direction:column;gap:14px';
const snug = 'padding:28px';
const six = '.post{gap:24px;padding-top:52px;padding-bottom:48px}.tn{font-size:26px;margin-top:10px}.tl{font-size:21px;margin-top:2px}';

const posts = {
  'social-card': () => side({ w: 1200, h: 630, head: TAGLINE, sub: SUB, size: 52, left: 420, url: 'zolvery.com',
    css: '.side{padding:30px 30px 26px 48px;gap:30px}.side .l{padding:6px 0}.side .sub{font-size:24px}.side .foot .pill{font-size:21px}.tn{font-size:19px;margin-top:8px}.shot{border-radius:20px}.shot img{border-radius:10px}',
    body: grid(3, [
      tile(P.sol, 'Solitaire', '', { pad: 10 }), tile(P.hockey, 'Hockey', '', cov()), tile(P.ur, 'Royal Game of Ur', '', { pad: 8 }),
      tile(P.afterTiles, 'Afterletter', '', { pad: 8 }), tile(P.football, 'American Football', '', cov('50% 60%')), tile(P.crok, 'Crokinole', '', { round: true, pad: 10 }),
    ], 'gap:14px 16px') }),
  // Cover for trailer-product-page: one large board, so it reads at thumbnail size.
  'trailer-thumbnail': () => top({ w: 1280, h: 720, head: `${COUNT} free games ${WHERE}.`, size: 46,
    css: '.top{padding:40px 52px 36px;gap:28px}.top h1{max-width:860px}.top .tile:first-child{grid-row:span 2}.top .tn{font-size:23px;margin-top:10px}.top .tl{font-size:20px}',
    body: grid(2, [
      tile(P.ur, 'Royal Game of Ur', 'A 4,500-year-old race', { pad: 22 }),
      tile(P.afterTiles, 'Afterletter', '', { pad: 12 }),
      tile(P.cabbage, 'Cabbage Watch', '', { pad: 12 }),
    ], 'grid-template-columns:minmax(0,1.9fr) minmax(0,1fr);gap:18px 24px') }),
  'posts/post-lineup': () => post({ head: TAGLINE, size: 70, css: six, body: grid(2, [
    tile(P.sol, 'Klondike Solitaire', 'The classic card game', tight),
    tile(P.hockey, 'Hockey', 'Three-on-three on the ice', cov('50% 55%')),
    tile(P.ur, 'Royal Game of Ur', 'A 4,500-year-old race', tight),
    tile(P.afterTiles, 'Afterletter', 'Letters change when used', tight),
    tile(P.football, 'American Football', 'Draw your own plays', cov('50% 70%')),
    tile(P.crok, 'Crokinole', 'Flick discs at the center', { round: true, pad: 10 }),
  ], 'gap:18px 24px') }),
  'posts/post-ur': () => post({ kicker: gname('royal-game-of-ur'), head: 'This board is 4,500 years old.', sub: 'Race seven pieces home. Land on a rival to send it back to the start.', body: shot(P.ur, { pad: 36 }) }),
  'posts/post-afterletter': () => post({ kicker: gname('afterletter'), head: 'Every letter you use changes.', foot: 'A new puzzle every day.', body: fitted(
    `<div class="lab">Spell PLANET</div>${card(P.afterBefore, 'width:560px')}${arrow('down', 48)}<div class="lab">Now P is R and A is E</div>${card(P.afterAfter, 'width:560px')}`, stack, snug) }),
  'posts/post-sports': () => post({ head: `Sports you can play ${WHERE}.`, body: grid(2, [
    tile(P.hockey, 'Hockey', 'Pass across and shoot', cov('50% 30%')),
    tile(P.football, 'American Football', 'Draw your routes, then throw', cov('50% 60%')),
    tile(P.hoops, 'Basketball', 'Time your shot', cov('50% 20%')),
    tile(P.golf, 'Mini Golf', 'A fresh course every day', cov('50% 25%')),
  ]) }),
  'posts/post-dailies': () => post({ head: 'Something new to play every day.', foot: 'No account needed to play.', body: grid(2, [
    tile(P.cabbage, 'Cabbage Watch', 'Keep the goats out', tight),
    tile(P.crow, 'Crowflight', 'Find the shortest trip', tight),
    tile(P.tank, 'Keen Eye', 'Fill the tank by eye', tight),
    tile(P.toad, 'Toad and Thistle', 'Lay out a little garden', tight),
  ]) }),
  'posts/post-history': () => post({ head: 'Old board games from around the world.', body: grid(2, [
    tile(P.ur, 'Royal Game of Ur', 'Mesopotamia', tight),
    tile(hist('bagh-chal'), 'Bagh-Chal', 'Nepal', tight),
    tile(hist('surakarta'), 'Surakarta', 'Java', tight),
    tile(hist('konane'), 'Kōnane', 'Hawaii', tight),
  ]) }),
  'posts/post-party': () => post({ kicker: gname('above-your-eyes'), head: 'Hold it to your forehead and guess.', sub: 'Your friends give clues. Tip the phone down when you get it.', body: shot(P.party, { pad: 36 }) }),
  'posts/post-deduction': () => post({ kicker: gname('branch-line'), head: 'One of you is bending the railway.', sub: 'Build the track together and work out who the hidden rival is.', body: shot(P.branch, { pad: 28 }) }),

  'posts/feature-together': () => post({ kicker: kick('Online multiplayer'), head: 'Invite a friend with a link.', sub: 'Each of you plays on your own device.', body: fitted(
    col(phone(P.onlineA, 430), "Maya's phone") + col(phone(P.onlineB, 430), "Theo's phone")) }),
  'posts/feature-ways': () => post({ kicker: kick('Live, turn-based, or in person'), head: 'Play now or over a few days.', sub: 'Take up to three days a move, or pass one phone around.', body: fitted(
    card(P.pace, 'width:560px') + col(phone(P.shared, 320), 'Pass and play on one phone'), 'flex-direction:column;gap:28px', snug) }),
  'posts/feature-chat': () => post({ kicker: kick('Play through chat'), head: 'Send your move back to the chat.', sub: 'The link preview shows whose turn it is and the board.', body: fitted(
    block(chat('Theo', [link('chat1', 1), msg('Nice try.'), link('chat2')]), 700, 40), '', snug) }),
  'posts/feature-open-source': () => post({ kicker: kick('Open source'), head: 'The code is on GitHub.', sub: 'Each game starts as one TypeScript file.', foot: 'github.com/AprovanLabs/zolvery', body: fitted(
    block(code('games/four-in-a-row/game.tsx', 21, 38, { size: 22 }), 1180, 30) + `<div class="row" style="gap:36px"><div style="font-size:44px;font-weight:650;letter-spacing:-.02em">The game it runs</div>${arrow('right', 64)}${card(P.four, 'width:400px')}</div>`, 'flex-direction:column;gap:36px', snug) }),
  'posts/feature-ai-beta': () => post({ kicker: kick('AI game building', 'Beta'), head: 'Describe a game and AI builds it.', foot: 'Beta, by invitation.', body: fitted(
    card(P.aiAsk, 'width:620px') + arrow('down', 44) + card(P.aiBoard, 'width:420px'), stack, snug) }),
};

const k = (slug) => gname(slug, undefined, 28);
const small = '.lab{font-size:30px}.col{gap:18px}';
const more = ['afterletter', 'judge-by-eye', 'toad-and-thistle', 'klondike-solitaire', 'mini-golf', 'crossword', 'sudoku', 'mango-mischief'];

const gallery = {
  'gallery/01-games': () => top({ head: TAGLINE, size: 46, body: grid(3, [
    tile(P.sol, 'Klondike Solitaire', 'The classic card game', { pad: 12 }),
    tile(P.hockey, 'Hockey', 'Three-on-three on the ice', { cover: true, pos: '50% 70%' }),
    tile(P.ur, 'Royal Game of Ur', 'A 4,500-year-old race', { pad: 12 }),
    tile(P.afterTiles, 'Afterletter', 'Letters change when used', { pad: 12 }),
    tile(P.crowMap, 'Crowflight', 'Find the shortest trip', { cover: true, pos: '50% 55%' }),
    tile(P.crok, 'Crokinole', 'Flick discs at the center', { round: true, pad: 10 }),
  ]) }),
  'gallery/02-royal-game-of-ur': () => side({ kicker: k('royal-game-of-ur'), head: 'This board is 4,500 years old.', sub: 'Land on a rival to send it back to the start.', left: 360, body: shot(P.urHit, { pad: 28 }) }),
  'gallery/03-afterletter': () => top({ head: 'Every letter you use turns into the next one.', size: 44, css: small, body: fitted(
    col(card(P.afterBefore, 'width:620px'), 'Spell PLANET') + `<div style="margin-bottom:130px">${arrow('right', 64)}</div>` + col(card(P.afterFlip, 'width:620px'), 'P becomes R, A becomes E'), 'gap:32px;align-items:flex-end') }),
  'gallery/04-hockey': () => top({ head: 'Play three-on-three hockey with friends.', size: 46, css: small, body: fitted(
    col(card(P.hockey, 'width:560px'), 'Shoot off the pass') + arrow('right', 64) + col(card(P.hockeyGoal, 'width:560px'), 'Score on a one-timer'), 'gap:40px', 'padding:24px') }),
  'gallery/05-chat': () => side({ head: 'Send your move in the group chat.', sub: 'The preview shows whose turn it is and the state of the board.', left: 380, body: fitted(block(chat('Game night', [
    msg('Who wants a rematch?', 0, 0, 'Priya'),
    msg('After I beat Sam.', 1),
    link('pv-color-claim', 0, 0, 'Sam'),
  ]), 640, 40)), css: '.cardx .link{width:92%}' }),
  'gallery/06-ways-to-play': () => top({ head: 'Play now, over a few days, or on one phone.', size: 44, css: small, body: fitted(
    col(card(P.pace, 'width:640px'), 'Live or turn-based online') + col(phone(P.shared, 380), 'Pass and play on one phone'), 'gap:64px;align-items:flex-end', 'padding:24px') }),
  'gallery/07-dailies': () => side({ head: 'A new puzzle every day.', sub: `Everyone gets the same puzzle, and you can play without an account. ${COUNT} free games in all.`, size: 60, left: 340,
    extra: `<div class="icons">${more.map((g) => `<img src="${icon(g)}">`).join('')}</div>`,
    css: '.icons{display:grid;grid-template-columns:repeat(4,56px);gap:14px;margin-top:14px}.icons img{width:56px;height:56px;border-radius:12px}',
    body: fitted(card(P.dailyCrow, 'width:560px') + card(P.dailyCabbage, 'width:560px'), 'gap:36px;align-items:flex-start', 'padding:24px') }),
  'gallery/08-open-source': () => top({ head: 'Open source. Each game starts as one TypeScript file.', size: 40, body: fitted(
    block(code('games/four-in-a-row/game.tsx', 21, 38, { size: 21 }), 1000, 28) + card(P.four, 'width:560px'), 'gap:40px') }),
};

export const stills = { ...posts, ...gallery };
