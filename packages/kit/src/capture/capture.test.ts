import { expect, it } from 'vitest';
import { answerAsk, askFor, captureBridge, FRAME_BYTES, readAsk } from './bridge';
import { retarget, settleCss } from './css';

it('points selectors at the stand-ins for html and body', () => {
  expect(retarget(':root, body > .a, html[data-x]')).toBe('z-html, z-body > .a, z-html[data-x]');
  expect(retarget('.body, #html, .card-body, tbody')).toBe('.body, #html, .card-body, tbody');
});

it('settles media queries and keeps rules as written', () => {
  const css = `/* } */ .a { border: var(--b); border-top: 0; content: "}" }
    @media (pointer: coarse) { body .b { color: red } }
    @media print { .c { display: none } }
    @keyframes spin { to { rotate: 1turn } }
    @font-face { font-family: F; font-display: swap; src: url(f) }
    @supports (gap: 1px) { @media (pointer: coarse) { .d { gap: 1px } } }`;
  const out = settleCss(css, (q) => q === '(pointer: coarse)');
  expect(out).toContain('.a{ border: var(--b); border-top: 0; content: "}" }');
  expect(out).toContain('z-body .b{ color: red }');
  expect(out).toContain('@supports (gap: 1px){.d{ gap: 1px }}');
  expect(out).toContain('font-family: F;');
  for (const gone of ['@media', '.c', 'keyframes', 'font-display']) expect(out).not.toContain(gone);
});

function pair(answer?: (id: string, call: (args: object) => Promise<unknown>) => void) {
  const bridge = captureBridge(
    () => 'next',
    (text) => {
      const ask = readAsk(text)!;
      answer?.(ask.id, async (args) => bridge.call('match', 'capture', args as any));
    },
  );
  return bridge;
}

it('carries a picture out of a frame in parts', async () => {
  const ask = { id: '3', scale: 1.5, background: 'ffffff' };
  expect(readAsk(askFor(ask))).toEqual(ask);
  expect(readAsk('some-element')).toBeNull();
  expect(readAsk(askFor({ ...ask, scale: 50 }))).toBeNull();

  const picture = `data:image/jpeg;base64,${'QUJD'.repeat(10_000)}`;
  const bridge = pair((id, call) => void answerAsk(call, id, picture));
  expect(await bridge.capture(1, 'ffffff', 1000)).toBe(picture);
  expect(bridge.call('match', 'move', {})).toBe('next');
});

it('takes only the picture it asked for', async () => {
  const quiet = pair();
  expect(
    quiet.call('match', 'capture', { id: '1', at: 0, part: 'QUJD', last: true }),
  ).toMatchObject({ ok: false });
  expect(await quiet.capture(1, 'ffffff', 10)).toBeNull();

  const failed = pair((id, call) => void answerAsk(call, id, null));
  expect(await failed.capture(1, 'ffffff', 1000)).toBeNull();
  for (const part of ['<svg>', 'A'.repeat(FRAME_BYTES * 2)]) {
    const bad = pair((id, call) => void call({ id, at: 0, part, last: true }));
    expect(await bad.capture(1, 'ffffff', 1000)).toBeNull();
  }
  const waiting = quiet.capture(1, 'ffffff', 1000);
  quiet.close();
  expect(await waiting).toBeNull();
});
