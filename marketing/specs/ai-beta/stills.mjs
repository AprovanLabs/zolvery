// Social card and posts for the AI builder.
import { logo, meta, cropOf, prompt, sized, fitIn, gname, tag, arrow } from '../../compose/index.mjs';

const box = (t) => cropOf(meta(t), ['box', 0]);
const beta = (s) => tag('AI game builder', s);
const ACCESS = 'Open to invited makers for now';

const css = `
.arrow{color:#3059d4}
.page{position:absolute;inset:0;padding:64px 64px 56px;display:flex;flex-direction:column}
.page header{display:flex;justify-content:space-between;align-items:center;margin-bottom:36px}
.page h1{font-size:72px;margin-bottom:36px}
.page footer{display:flex;justify-content:space-between;align-items:center;margin-top:32px;font-size:30px}
.page footer .muted{font-weight:500;letter-spacing:-.015em;font-size:28px}
.main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;align-items:center}
.well{background:#f1f1f4;border-radius:40px;display:flex;align-items:center;justify-content:center}
.cardx{box-shadow:0 2px 0 rgba(24,24,27,.06),0 14px 36px rgba(24,24,27,.13)}
.gname img{border-radius:0}
.step{display:flex;gap:18px;align-items:flex-start}
.step i{font-style:normal;flex:none;width:48px;height:48px;border-radius:50%;background:#3059d4;color:#fff;font-weight:700;font-size:26px;display:grid;place-items:center}
.step b{display:block;font-size:34px;font-weight:700;letter-spacing:-.03em;line-height:1.15;margin-top:3px}
.step span{display:block;font-size:27px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.3;margin-top:8px;text-wrap:balance}
.line{white-space:nowrap;font-size:28px;font-weight:500;color:#5f5f68;letter-spacing:-.015em;line-height:1.28;text-wrap:balance}
.q{font-weight:550;letter-spacing:-.02em;line-height:1.25;text-wrap:pretty}
`;
const page = (head, body) => ({ w: 1080, h: 1350, css, html: `<div class="page"><header>${logo(40)}${beta(30)}</header><h1>${head}</h1><div class="main" data-fit>${body}</div><footer><div class="pill">zolvery.com</div><div class="muted">${ACCESS}</div></footer></div>` });
const step = (n, t, d) => `<div class="step"><i>${n}</i><div><b>${t}</b><span>${d}</span></div></div>`;
const down = (inner, gap = 18, extra = '') => `<div style="display:flex;flex-direction:column;align-items:center;gap:${gap}px;${extra}">${inner}</div>`;
const flex = (inner, gap = 24, extra = '') => `<div style="display:flex;align-items:center;gap:${gap}px;${extra}">${inner}</div>`;

const example = (id, still) => `<div style="display:flex;flex-direction:column;gap:14px">
  <div class="well" style="height:306px;border-radius:32px">${fitIn(still, 420, 280, undefined, 20)}</div>
  ${gname(id, undefined, 28)}
  <div class="q muted" style="font-size:24px;font-weight:500;margin-top:-6px">“${prompt(id)}”</div></div>`;
const half = (still, t, d) => down(`<div class="well" style="padding:16px;border-radius:30px">${sized(still, 400, [0.01, 0.01, 0.98, 0.98], 18)}</div><div class="line"><b style="color:#18181b">${t}:</b> ${d}</div>`, 14);

export const stills = {
  'ai-beta-social-card': () => ({ w: 1200, h: 630, css, html: `
    <div style="position:absolute;left:64px;top:0;bottom:0;width:540px;display:flex;flex-direction:column;justify-content:center;align-items:flex-start">
      ${flex(logo(34) + beta(22), 28)}
      <h1 style="font-size:62px;margin:30px 0 26px">Describe a game and play it</h1>
      ${sized('ui-typed', 390, box('ui-type'), 22)}
      ${flex(`<div class="pill" style="font-size:24px">zolvery.com</div><div class="muted" style="font-size:21px;font-weight:500;letter-spacing:-.01em">${ACCESS}</div>`, 20, 'margin-top:30px')}
    </div>
    <div class="well" style="position:absolute;right:32px;top:32px;bottom:32px;width:540px;border-radius:36px">
      ${sized('lily', 440, [0.04, 0.01, 0.92, 0.97], 24)}
    </div>` }),

  'ai-beta-post-1-how-it-works': () => page('How the AI builder works', `
    ${flex(
      down(step(1, 'Describe a game', 'One sentence is enough.') + `<div class="well" style="width:100%;flex:1;border-radius:32px">${sized('ui-typed', 410, box('ui-type'), 24)}</div>`, 22, 'flex:1;align-items:stretch;align-self:stretch') +
      down(step(2, 'It builds and tests it', 'Usually in under a minute.') + `<div class="well" style="width:100%;flex:1;border-radius:32px">${sized('ui-build', 390, box('ui-build'), 24)}</div>`, 22, 'flex:1;align-items:stretch;align-self:stretch'),
      24, 'width:100%;height:430px')}
    <div style="margin:10px 0">${arrow('down', 40)}</div>
    <div class="well" style="width:100%;padding:20px 20px 20px 36px;border-radius:32px;justify-content:space-between;gap:30px">
      ${step(3, 'Play it', 'Ask for changes, or share it with friends by link.')}
      ${sized('g-lily', 420, undefined, 24)}
    </div>`),

  'ai-beta-post-2-ask-for-a-change': () => page('Ask for a change and try it first', `
    <div class="well" style="width:100%;padding:24px">${sized('ui-compact', 836, undefined, 24)}</div>`),

  'ai-beta-post-3-before-and-after': () => page('Change the rules by asking', `
    ${sized('hb-prop', 510, [0.005, 0.01, 0.99, 0.98], 26)}
    ${flex(half('harbor0', 'Before', 'three boats, first to 5') + arrow('right', 40) + half('harbor', 'After', 'two boats, first to 3'), 14, 'margin-top:30px')}`),

  'ai-beta-post-4-examples': () => page('What four prompts made', `<div style="display:grid;grid-template-columns:1fr 1fr;gap:28px 32px;width:100%">
    ${example('ai-lily-hop', 'g-lily')}${example('ai-three-bridges', 'g-bridges')}
    ${example('ai-dots-and-boxes', 'g-dots')}${example('ai-moth-lantern', 'g-moth')}
  </div>`),
};
