import { expect, it } from 'vitest';
import { ApiFailure } from '../app/api';
import { linker, VISITOR } from './link';

function setup(o: { able?: boolean; jws?: string | null } = {}) {
  const sent: object[] = [];
  const fails: unknown[] = [];
  let asked = 0;
  const l = linker(
    {
      ready: Promise.resolve(),
      can: () => o.able ?? true,
      call: (async () => {
        asked++;
        return { jws: o.jws === undefined ? 'a.b.c' : o.jws };
      }) as any,
    },
    async (body) => {
      sent.push(body);
      if (fails.length) throw fails.shift();
      return { linked: true };
    },
  );
  return { l, sent, fails, asked: () => asked };
}

it('links each player once and sends only the transaction', async () => {
  const { l, sent, asked } = setup();
  await Promise.all([l.link('a'), l.link('a')]);
  await l.link('a');
  await l.link('b');
  expect(sent).toEqual([{ jws: 'a.b.c' }, { jws: 'a.b.c' }]);
  expect(asked()).toBe(1);
});

it('does nothing without the call or a transaction', async () => {
  for (const o of [{ able: false }, { jws: null }]) {
    const { l, sent } = setup(o);
    await l.link('a');
    expect(sent).toEqual([]);
  }
});

it('tries again only after passing failures', async () => {
  const { l, sent, fails } = setup();
  fails.push(new ApiFailure(503, 'busy'), new ApiFailure(400, 'bad'));
  await l.link('a');
  await l.retry();
  await l.retry();
  expect(sent).toHaveLength(2);
  fails.push(new ApiFailure(401, 'none'));
  await l.link(VISITOR);
  await l.link(VISITOR);
  expect(sent).toHaveLength(4);
});
