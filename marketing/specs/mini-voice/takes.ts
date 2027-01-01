// @ts-nocheck
// Mini mode games played by voice in a small window beside other work on a desktop.
// Every move played is the one the model chose.
import { miniTake } from 'kit';

// The desk every window floats on, in points. It fills the video's panel.
const W = 480, H = 400, BAR = 24, EDGE = 16;

const css = `
#desk{background:linear-gradient(155deg,#dfe0e6,#c9cbd4)}
.menu{position:absolute;left:0;right:0;top:0;height:20px;display:flex;align-items:center;gap:12px;padding:0 18px;background:rgba(255,255,255,.62);font-size:10px;font-weight:500;color:#3f3f46}
.menu b{font-weight:700;color:#18181b}.menu span:last-child{margin-left:auto}
.work{position:absolute;background:#fafafb;border-radius:11px;overflow:hidden;box-shadow:0 0 0 1px rgba(24,24,27,.09),0 6px 18px rgba(24,24,27,.1);color:#5d5d66}
.work header{height:22px;display:flex;align-items:center;gap:4px;padding:0 9px;background:#efeff2;border-bottom:1px solid #e3e3e8;font-size:10px;font-weight:600}
.work header i{width:7px;height:7px;border-radius:50%;background:#cfcfd6}.work header i:nth-child(3){margin-right:7px}
.ln{height:6px;border-radius:3px;background:#e1e1e7;margin:8px 0}
.doc{padding:12px 16px}.doc h3{font-size:15px;font-weight:750;letter-spacing:-.02em;color:#3f3f46;margin:0 0 8px}
.doc h4{font-size:11px;font-weight:700;color:#52525b;margin:16px 0 4px}
.sheet{display:grid;grid-template-columns:repeat(7,1fr);font-size:9.5px;font-variant-numeric:tabular-nums}
.sheet div{height:20px;border-right:1px solid #e8e8ed;border-bottom:1px solid #e8e8ed;display:flex;align-items:center;justify-content:flex-end;padding:0 6px}
.sheet .h{background:#f0f0f3;font-weight:650}.sheet .on{box-shadow:inset 0 0 0 1.5px #8a8a94}
.bars{display:flex;align-items:flex-end;gap:7px;height:80px;padding:0 14px;margin-top:14px;border-bottom:1px solid #dcdce2}.bars i{flex:1;background:#cfd0d8;border-radius:3px 3px 0 0}
.mail{display:flex;height:100%}.mail aside{width:124px;flex:none;border-right:1px solid #e8e8ed}.mail aside div.m{padding:8px 11px;border-bottom:1px solid #eeeef1;font-size:10.5px}.mail aside b{color:#3f3f46;font-weight:650}.mail aside .ln{margin:5px 0 0;height:5px}
.mail aside .m.on{background:#ececf1}
.cal{display:grid;grid-template-columns:repeat(5,1fr)}.cal>div{border-right:1px solid #e8e8ed;height:340px;position:relative;background:repeating-linear-gradient(#fafafb 0 39px,#eeeef1 39px 40px)}
.cal b{display:block;text-align:center;font-size:10px;padding:6px 0;background:#fafafb;border-bottom:1px solid #e8e8ed}
.cal i{position:absolute;left:4px;right:4px;border-radius:5px;background:#e2e3ea;font:600 9.5px Inter;padding:5px 6px;color:#52525b;border-left:3px solid #a9aab5}
.cur{position:absolute;width:14px;height:19px;filter:drop-shadow(0 1px 1px rgba(0,0,0,.3))}
`;
const work = (title, [x, y, w, h], body) => `<div class="work" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px"><header><i></i><i></i><i></i>${title}</header>${body}</div>`;
const lines = (...ws) => ws.map((w) => `<div class="ln" style="width:${w}%"></div>`).join('');
const cursor = (x, y) => `<svg class="cur" style="left:${x}px;top:${y}px" viewBox="0 0 15 20"><path d="M1 1v15l4-3.6 2.7 6 2.4-1-2.7-6H14z" fill="#18181b" stroke="#fff" stroke-width="1.3" stroke-linejoin="round"/></svg>`;
const menu = (app, time) => `<div class="menu"><b>${app}</b><span>File</span><span>Edit</span><span>View</span><span>Window</span><span>Help</span><span>${time}</span></div>`;

const sheet = () => {
  const rows = [['', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'], ...['Rent', 'Travel', 'Supplies', 'Software', 'Events', 'Hiring', 'Training', 'Other', 'Total'].map((r, i) => [r, ...[0, 1, 2, 3, 4, 5].map((j) => (1200 + ((i * 7919 + j * 104729) % 8000)).toLocaleString('en-US'))])];
  return `<div class="sheet">${rows.flatMap((r, i) => r.map((c, j) => `<div class="${i ? '' : 'h'} ${i === 3 && j === 5 ? 'on' : ''}">${c}</div>`)).join('')}</div><div class="bars">${[40, 62, 55, 80, 70, 95, 76, 58, 84, 66, 100].map((h) => `<i style="height:${h}%"></i>`).join('')}</div>`;
};
const mail = () => `<div class="mail"><aside>${['Sam', 'June', 'Omar', 'Lena', 'Kai', 'Rosa', 'Dev'].map((n, i) => `<div class="m ${i === 1 ? 'on' : ''}"><b>${n}</b>${lines(92 - (i % 3) * 12, 58 + (i % 2) * 18)}</div>`).join('')}</aside><div class="doc" style="flex:1"><h3>Re: Friday lunch</h3>${lines(95, 88, 92, 60)}</div></div>`;
const EVENTS = [[[36, 44, 'Standup'], [120, 70, 'Review'], [230, 56, 'Catch up']], [[60, 56, 'Design'], [170, 80, 'Planning']], [[36, 44, 'Standup'], [200, 60, 'Lunch']]];
const cal = () => `<div class="cal">${['Mon', 'Tue', 'Wed', 'Thu', 'Fri'].map((d, i) => `<div><b>${d}</b>${EVENTS[i % 3].map(([t, h, n]) => `<i style="top:${t}px;height:${h}px">${n}</i>`).join('')}</div>`).join('')}</div>`;

const DESKS = {
  doc: menu('Docs', 'Tue 10:42') + work('Project brief', [10, 30, 400, 350], `<div class="doc"><h3>Launch</h3>${lines(96, 90, 93, 55)}<h4>Goals</h4>${lines(92, 97, 84, 90, 70)}<h4>Dates</h4>${lines(95, 80, 88, 60)}</div>`) + cursor(52, 300),
  sheet: menu('Sheets', 'Tue 11:15') + work('Budget', [70, 30, 400, 340], sheet()) + cursor(420, 318),
  mail: menu('Mail', 'Tue 2:08') + work('Inbox', [10, 30, 400, 350], mail()) + cursor(92, 250),
  cal: menu('Calendar', 'Tue 4:26') + work('This week', [118, 30, 352, 350], cal()) + cursor(400, 290),
};

/** A window of `size` floating on a desk, toward one side so the work behind it shows. */
const on = (desk, [w, h], side = 'right') => ({ size: [w, h], frame: { bar: BAR, desk: { w: W, h: H, x: side === 'right' ? W - w - EDGE : EDGE, y: H - h - BAR - EDGE, html: DESKS[desk], css } } });

export const takes = {};
const take = (name, slug, o) => { takes[name] = miniTake(name, slug, { tempo: 1.1, countdown: 1, lead: 0.4, after: 1.8, ...o }); };
const only = (n) => (s) => s.slice(0, n);

take('mini-ur', 'royal-game-of-ur', {
  seed: 5, at: 16, ...on('doc', [368, 300]), wording: 'legal', steps: only(1),
  say: [
    ['Move my front piece.', { expect: /front piece/, countdown: 2, wait: 0.55, cancel: 'Actually, scratch that.', after: 0.6 }],
    ['Bump them back to the start.', { expect: /Capture/ }],
  ],
});
take('mini-carryover', 'carryover', {
  seed: 59, at: 12, ...on('sheet', [340, 308], 'left'),
  say: [['Win it with the cheapest card.', { expect: /7 of hearts/ }]],
});
const dice = (m) => {
  const [, kept, verb, n] = /^Keep (.+) and (roll|bank) (\d+)$/.exec(m.label) ?? [];
  if (!kept) return;
  const d = kept.split(', ');
  if (verb === 'bank') return `Bank ${n}`;
  if (d.length === 3 && new Set(d).size === 1) return `Keep three ${d[0]}s and roll`;
  if (d.length === 2 && d[0] === d[1]) return `Keep two ${d[0]}s and roll`;
  return `Keep ${kept} and roll`;
};
take('mini-dice', 'ones-and-fives', {
  seed: 77, at: 3, ...on('mail', [328, 320]), reword: dice, steps: only(1),
  say: [
    ['Keep the ones and roll.', { expect: /three 1s and roll/, after: 0.3 }],
    ['Bank it all.', { expect: /Bank 2000/ }],
  ],
});
take('mini-chess', 'chess', {
  seed: 7, line: [['move', 'e2e4']], ...on('cal', [300, 328], 'left'), wording: 'legal', hold: 0.5,
  say: [
    ['Develop one of my knights.', { expect: 'ask', after: 1.1 }],
    ['The first one.', { expect: /Knight/ }],
  ],
});
