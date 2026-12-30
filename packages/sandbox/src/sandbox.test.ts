import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { createSandbox, ENGINE, type Sandbox, type SandboxError } from './index';

let box: Sandbox;
beforeAll(async () => {
  box = await createSandbox({
    limits: { ticks: 50, memoryBytes: 8 * 1024 * 1024, inputChars: 1000, outputChars: 1000 },
  });
});

const kind = (program: string, ...args: unknown[]) =>
  box.run(program, args).then(
    () => 'ok',
    (e: SandboxError) => e.kind ?? String(e),
  );

describe('sandbox', () => {
  it('applies a function to JSON arguments', async () => {
    expect(await box.run('(s, m) => ({ n: s.n + m })', [{ n: 1 }, 2])).toEqual({ n: 3 });
    expect(await box.run('var x = 2; () => x', [])).toBe(2);
    expect(await box.run('() => {}', [])).toBeNull();
  });

  it('keeps nothing between runs', async () => {
    const p =
      'var n = 0; () => (globalThis.seen = (globalThis.seen || 0) + 1, ++n + globalThis.seen)';
    expect(await box.run(p, [])).toBe(2);
    expect(await box.run(p, [])).toBe(2);
  });

  it('hides the clock, randomness, and the host', async () => {
    const hidden = ['Date', 'performance', 'WeakRef', 'process', 'require', 'fetch', 'setTimeout'];
    expect(await box.run(`() => [${hidden.map((h) => `typeof ${h}`).join()}]`, [])).toEqual(
      hidden.map(() => 'undefined'),
    );
    expect(await kind('() => Math.random()')).toBe('thrown');
  });

  it('enforces limits', async () => {
    expect(await kind('() => { for (;;) { try { for (;;) {} } catch {} } }')).toBe('budget');
    expect(await kind('for (;;) {}')).toBe('budget');
    expect(await kind('() => /^(a+)+$/.test("a".repeat(40) + "b")')).toBe('budget');
    expect(await kind('() => { const a = []; for (;;) a.push(new Array(10000).fill(1)); }')).toBe(
      'memory',
    );
    expect(await kind('(function f() { return f() + 1; })')).toBe('memory');
    expect(await kind('() => "x".repeat(2000)')).toBe('size');
    expect(await kind('() => 1', 'x'.repeat(2000))).toBe('size');
  });

  it('spends the same budget every time', async () => {
    const p = '(n) => { let s = 0; for (let i = 0; i < n; i++) s += i; return s; }';
    const outcome = (n: number) =>
      box.run(p, [n], { ticks: 5 }).then(
        () => true,
        () => false,
      );
    for (const n of [10_000, 30_000, 40_000, 50_000, 100_000]) {
      expect(await outcome(n)).toBe(await outcome(n));
    }
  });

  it('reports bad programs', async () => {
    expect(await kind('(')).toBe('program');
    expect(await kind('42')).toBe('program');
    expect(await kind('async () => 1')).toBe('program');
    await expect(box.run('() => { throw new Error("nope") }', [])).rejects.toThrow('nope');
    expect(await kind('throw { get message() { throw 1 } }')).toBe('program');
    expect(await kind('throw { get message() { for (;;) {} } }')).toBe('budget');
    expect(await kind('() => { throw { get message() { throw 1 } } }')).toBe('thrown');
    expect(await kind('() => JSON.parse("[")')).toBe('thrown');
  });

  it('cannot be fooled by replacing JSON', async () => {
    expect(await box.run('() => { JSON.stringify = () => "1"; return 2; }', [])).toBe(2);
  });

  it('names the pinned engine', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    expect(ENGINE).toBe(`quickjs-wasi@${pkg.dependencies['quickjs-wasi']}`);
  });
});
