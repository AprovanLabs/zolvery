// App Store screenshots and app preview. `pnpm marketing shots app-store` lists the captures to make.
// `pnpm marketing render app-store --captures <dir>` renders them all. Times are seconds into a recording.
import { COUNT, storefront, chat, msg, link, icon, nameOf } from '../../compose/index.mjs';

// ---- Stand-ins for drafts
const bubble = (name, me) => link(name, me, 0, '', '');
const grid = (slugs) => slugs.map((s) => `<span><img src="${icon(s)}">${nameOf(s)}</span>`).join('');
const row = (slug, who, state) => `<div class="mock-row"><img src="${icon(slug)}"><div>${nameOf(slug)}<small>With ${who}</small></div><em>${state}</em></div>`;
const page = (title, body) => `<div class="mock-page"><h3>${title}</h3>${body}</div>`;
const picker = () => chat('Theo', [msg('Rematch tonight?')]) + `<div class="mock-pick"><h3>Zolvery</h3><div>${grid(['royal-game-of-ur', 'mancala', 'four-in-a-row', 'upslope', 'color-claim', 'five-scales'])}</div></div>`;

const captures = {
  catalog: { show: 'Games tab with the catalog in view. For video, scroll slowly for 5 seconds.',
    standIn: { html: () => page('Games', `<div class="mock-grid">${grid(['royal-game-of-ur', 'afterletter', 'hockey', 'cabbage-watch', 'klondike-solitaire', 'crokinole', 'mancala', 'crowflight', 'american-football', 'chess', 'who-found-biscuit', 'mini-golf', 'backgammon', 'upslope', 'branch-line'])}</div>`) } },
  ur: { slug: 'royal-game-of-ur', sound: 'place', show: 'Royal Game of Ur mid-game with pieces on the shared row. Record 8 seconds with a capture or a rosette.',
    standIn: { take: 'urlong', from: 0.4, at: 3.5 } },
  afterletter: { slug: 'afterletter', sound: 'flip', show: 'Afterletter with a word half spelled. Record 8 seconds spelling and playing one word.',
    standIn: { take: 'afterlong', from: 2.7, at: 'p1-0.2', crop: [0, 0, 1, 0.82] } },
  hockey: { slug: 'hockey', sound: 'clack', show: 'Hockey in play near the goal. Record 8 seconds that end in a goal.',
    standIn: { take: 'hockey', from: 1.2, at: 4.2, crop: [0, 0, 1, 0.68] } },
  cabbage: { slug: 'cabbage-watch', sound: 'place', show: "Today's Cabbage Watch with a few gardeners placed. Record 8 seconds moving gardeners, then Go.",
    standIn: { take: 'cabbagelong', from: 4.8, at: 5.5 } },
  solitaire: { slug: 'klondike-solitaire', sound: 'card', show: 'Klondike Solitaire partway through. Record 8 seconds of steady moves.',
    standIn: { take: 'sollong', from: 0.3, at: 3 } },
  shared: { sound: 'place', show: 'A pass-and-play game on one phone, such as Bagh-Chal, with both players named.',
    standIn: { take: 'shared2', from: 0.3, at: 3, crop: [0, 0.17, 1, 0.72] } },
  turns: { show: 'Your turn tab with two or three tables waiting, against made-up players.',
    standIn: { html: () => page('Your turn', row('mancala', 'Theo', 'Your turn') + row('royal-game-of-ur', 'Priya', 'Your turn') + row('upslope', 'Sam', 'Your turn') + '<h4>Waiting</h4>' + row('color-claim', 'June', 'Their turn') + row('four-in-a-row', 'Theo', 'Their turn')) } },
  'chat-picker': { show: 'Messages: the Zolvery game picker open in a chat with a made-up contact. No phone numbers.',
    standIn: { html: picker } },
  'chat-board': { sound: 'drop', show: 'Messages: a board open full height, such as Four in a Row or Mancala. Record 8 seconds making a move and sending it.',
    standIn: { take: 'online-a', from: 0.4, at: 4, crop: [0, 0.09, 1, 0.62] } },
  'chat-thread': { show: 'Messages: a made-up conversation with a game bubble showing the board. No phone numbers.',
    standIn: { html: () => chat('Theo', [msg('One more game?'), bubble('chat1', 1), msg('Nice try.'), bubble('chat2')]) } },
  'chat-invite': { show: 'Messages: an invite from a friend, open and ready to join.',
    standIn: { html: () => chat('Sam', [msg('Want to play?'), bubble('pv-color-claim'), msg("You're on.", 1)]) } },
};

const screenshots = [
  { name: 'catalog', shot: 'catalog', head: `${COUNT} games, from solitaire to hockey` },
  { name: 'chat', shot: 'chat-thread', head: 'Play a friend right in your chat' },
  { name: 'ur', shot: 'ur', head: 'This board is about 4,500 years old' },
  { name: 'afterletter', shot: 'afterletter', head: 'Every letter you use changes' },
  { name: 'hockey', shot: 'hockey', head: 'Pass across and score' },
  { name: 'cabbage', shot: 'cabbage', head: 'A new puzzle every day' },
  { name: 'shared', shot: 'shared', head: 'Take turns on one phone' },
  { name: 'turns', shot: 'turns', head: 'See every game waiting on you' },
];

const imessage = [
  { name: 'thread', shot: 'chat-thread', head: 'Send your move in the chat' },
  { name: 'picker', shot: 'chat-picker', head: 'Pick a game to start' },
  { name: 'board', shot: 'chat-board', head: 'Make your move without leaving' },
  { name: 'invite', shot: 'chat-invite', head: 'Your friend taps to join' },
];

// 120 bpm, so two beats make a second. 52 beats and the end card come to 28.6 seconds.
const previews = {
  overview: { music: 'kitchen-table', scenes: [
    { shot: 'catalog', beats: 6, head: `${COUNT} games in one app` },
    { shot: 'ur', beats: 8, head: 'This board is about 4,500 years old' },
    { shot: 'afterletter', beats: 8, head: 'Every letter you use changes' },
    { shot: 'hockey', beats: 8, head: 'Pass across and score' },
    { shot: 'cabbage', beats: 8, head: 'Keep the goats off the cabbages' },
    { shot: 'solitaire', beats: 6, head: 'And yes, solitaire' },
    { shot: 'chat-board', beats: 8, head: 'Play a friend in your chat' },
  ] },
};

export const { stills, videos, device } = storefront({ captures, screenshots, imessage, previews });
