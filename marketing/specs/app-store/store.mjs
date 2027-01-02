// App Store screenshots and app preview. The lineup is shared with Google Play, and the toolkit
// records its game scenes. `pnpm marketing shots app-store` lists the native screens to capture.
// `pnpm marketing render app-store --captures <dir>` renders them all.
import { storefront, chat, msg, link, icon, nameOf } from '../../compose/index.mjs';
import { storeLineup } from '../store-lineup/lineup.mjs';

// ---- Stand-ins for drafts
const bubble = (name, me) => link(name, me, 0, '', '');
const grid = (slugs) => slugs.map((s) => `<span><img src="${icon(s)}">${nameOf(s)}</span>`).join('');
const row = (slug, who, state) => `<div class="mock-row"><img src="${icon(slug)}"><div>${nameOf(slug)}<small>With ${who}</small></div><em>${state}</em></div>`;
const page = (title, body) => `<div class="mock-page"><h3>${title}</h3>${body}</div>`;
const picker = () => chat('Theo', [msg('Rematch tonight?')]) + `<div class="mock-pick"><h3>Zolvery</h3><div>${grid(['royal-game-of-ur', 'mancala', 'four-in-a-row', 'upslope', 'color-claim', 'five-scales'])}</div></div>`;

// Screens the app draws itself, captured on an iPhone or simulator.
const shared = storeLineup('apple', {
  catalog: { show: 'Games tab with the catalog in view.',
    standIn: { html: () => page('Games', `<div class="mock-grid">${grid(['royal-game-of-ur', 'afterletter', 'hockey', 'cabbage-watch', 'klondike-solitaire', 'crokinole', 'mancala', 'crowflight', 'american-football', 'chess', 'who-found-biscuit', 'mini-golf', 'backgammon', 'upslope', 'branch-line'])}</div>`) } },
  turns: { show: 'Your turn tab with two or three tables waiting, against made-up players.',
    standIn: { html: () => page('Your turn', row('mancala', 'Theo', 'Your turn') + row('royal-game-of-ur', 'Priya', 'Your turn') + row('upslope', 'Sam', 'Your turn') + '<h4>Waiting</h4>' + row('color-claim', 'June', 'Their turn') + row('four-in-a-row', 'Theo', 'Their turn')) } },
  chat: { file: 'chat-thread', show: 'Messages: a made-up conversation with a game bubble showing the board. No phone numbers.',
    standIn: { html: () => chat('Theo', [msg('One more game?'), bubble('chat1', 1), msg('Nice try.'), bubble('chat2')]) } },
  friend: { file: 'chat-board', sound: 'drop', show: 'Messages: a Four in a Row board open full height. Record 8 seconds making a move and sending it.',
    standIn: { take: 'online-a', from: 0.4, at: 4, crop: [0, 0.09, 1, 0.62] } },
});

const captures = {
  ...shared.captures,
  'chat-picker': { show: 'Messages: the Zolvery game picker open in a chat with a made-up contact. No phone numbers.',
    standIn: { html: picker } },
  'chat-invite': { show: 'Messages: an invite from a friend, open and ready to join.',
    standIn: { html: () => chat('Sam', [msg('Want to play?'), bubble('pv-color-claim'), msg("You're on.", 1)]) } },
};

const imessage = [
  { name: 'thread', shot: 'chat', head: 'Send your move in the chat' },
  { name: 'picker', shot: 'chat-picker', head: 'Pick a game to start' },
  { name: 'board', shot: 'friend', head: 'Make your move without leaving', brand: true },
  { name: 'invite', shot: 'chat-invite', head: 'Your friend taps to join' },
];

export const { stills, videos, device } = storefront({ ...shared, captures, imessage });
