// Screens the iOS app draws itself, captured on a device or simulator. The iPhone and iPad sets
// share these files and differ in the games their draft stand-ins show.
import { chat, msg, link, icon, nameOf } from '../../compose/index.mjs';

const bubble = (name, me) => link(name, me, 0, '', '');
const grid = (slugs) => slugs.map((s) => `<span><img src="${icon(s)}">${nameOf(s)}</span>`).join('');
const row = (slug, who, state) => `<div class="mock-row"><img src="${icon(slug)}"><div>${nameOf(slug)}<small>With ${who}</small></div><em>${state}</em></div>`;
const page = (title, body) => `<div class="mock-page"><h3>${title}</h3>${body}</div>`;

/**
 * Device captures by scene name. `catalog` (optional), `turns` (five slugs), and `picker` fill the stand-ins.
 * `bubbles` names three recorded link previews, and `board` is the stand-in for a game in Messages.
 */
export function nativeCaptures({ catalog, turns, picker, bubbles, board, plays = 'a Four in a Row board' }) {
  const [b1, b2, b3] = bubbles;
  return {
    ...(catalog ? { catalog: { show: 'Games tab with the catalog in view.',
      standIn: { html: () => page('Games', `<div class="mock-grid">${grid(catalog)}</div>`) } } } : {}),
    turns: { show: 'Your turn tab with two or three tables waiting, against made-up players.',
      standIn: { html: () => page('Your turn', ['Theo', 'Priya', 'Sam'].map((who, i) => row(turns[i], who, 'Your turn')).join('') + '<h4>Waiting</h4>' + row(turns[3], 'June', 'Their turn') + row(turns[4], 'Theo', 'Their turn')) } },
    chat: { file: 'chat-thread', show: 'Messages: a made-up conversation with a game bubble showing the board. No phone numbers.',
      standIn: { html: () => chat('Theo', [msg('One more game?'), bubble(b1, 1), msg('Nice try.'), bubble(b2)]) } },
    friend: { file: 'chat-board', sound: 'drop', show: `Messages: ${plays} open full height. Record 8 seconds making a move and sending it.`, standIn: board },
    'chat-picker': { show: 'Messages: the Zolvery game picker open in a chat with a made-up contact. No phone numbers.',
      standIn: { html: () => chat('Theo', [msg('Rematch tonight?')]) + `<div class="mock-pick"><h3>Zolvery</h3><div>${grid(picker)}</div></div>` } },
    'chat-invite': { show: 'Messages: an invite from a friend, open and ready to join.',
      standIn: { html: () => chat('Sam', [msg('Want to play?'), bubble(b3), msg("You're on.", 1)]) } },
  };
}

/** The screenshots for the App Store for iMessage. */
export const IMESSAGE = [
  { name: 'thread', shot: 'chat', head: 'Send your move in the chat' },
  { name: 'picker', shot: 'chat-picker', head: 'Pick a game to start' },
  { name: 'board', shot: 'friend', head: 'Make your move without leaving', brand: true },
  { name: 'invite', shot: 'chat-invite', head: 'Your friend taps to join' },
];
