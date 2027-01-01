import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { splitKit } from './modules';
import { splitParts } from './parts';
import { joinStyles, madeClasses, namedClasses, splitStyles } from './styles';

const css =
  ':root{--a:1}.z-a{color:red}.z-a b{color:blue}.z-b .z-c{top:0}.z-d,.z-e{top:1}' +
  ':is(.z-f,.z-g) i{top:2}p:not(.z-h){top:3}@media print{.z-a{top:4}.z-i{top:5}}' +
  '@font-face{src:url(x)}.z-j{animation:z-spin 1s}@keyframes z-spin{to{top:0}}' +
  '@keyframes z-fade{to{top:0}}';

it('keeps the styles that can match the classes in a frame', () => {
  const rules = splitStyles(css);
  const only = (...c: string[]) => joinStyles(rules, new Set(c));
  expect(joinStyles(rules, null)).toBe(css);
  expect(only()).toBe(':root{--a:1}p:not(.z-h){top:3}@font-face{src:url(x)}');
  expect(only('z-a')).toContain('.z-a{color:red}.z-a b{color:blue}');
  expect(only('z-a')).toContain('@media print{.z-a{top:4}}');
  expect(only('z-b')).not.toContain('.z-c');
  expect(only('z-b', 'z-c')).toContain('.z-b .z-c');
  expect(only('z-e')).toContain('.z-d,.z-e');
  expect(only('z-g')).toContain(':is(.z-f,.z-g)');
  expect(only('z-j')).toContain('@keyframes z-spin');
  expect(only('z-j')).not.toContain('z-fade');
  expect(only('z-fade')).toContain('@keyframes z-fade');
});

it('reads kit classes from code', () => {
  expect(madeClasses('a("z-one two z-two");b(".z-three");c("var(--z-ink)")')).toEqual([
    'z-one',
    'z-two',
  ]);
  expect(namedClasses(['.z-one{}', 'x'])).toEqual(new Set(['z-one']));
  expect(namedClasses([`\`z-card-\${kind}\``])).toBeNull();
  expect(namedClasses(["'z-' + kind"])).toBeNull();
});

it('writes every class of the kit out in full', async () => {
  const src = fileURLToPath(new URL('..', import.meta.url));
  const kit = await splitKit(
    build,
    src,
    { zolvery: 'index.ts', runtime: 'view/runtime.ts' },
    { target: 'es2022', jsx: 'automatic', packages: 'external' },
    undefined,
    true,
  );
  const joined = Object.entries(kit.files).filter(([, text]) => !namedClasses([text]));
  expect(joined.map(([file]) => file)).toEqual([]);
});

it('splits a module into declarations that stand alone', () => {
  const out = splitParts(
    ts,
    `import { x } from "./x.js";
var one = 1, two = 2;
var count = 0;
function up() { count++; }
function read() { return count; }
function ping(n) { return n ? pong(n - 1) : 0; }
function pong(n) { return ping(n); }
var heard = new Set();
function wire(l) { return () => l.forEach((f) => f()); }
var wired = wire(heard);
function hear(f) { heard.add(f); }
function other() { return { one: x }; }
export { one, two, up, read, ping, hear, other as renamed };`,
  )!;
  const at = (n: string) => out.owner.get(n);
  expect(at('one')).not.toBe(at('two'));
  expect(at('up')).toBe(at('read'));
  expect(at('ping')).toBe(at('pong'));
  expect(at('wired')).toBe(at('heard'));
  expect(out.parts[at('hear')!].inner).toEqual(['heard']);
  expect(out.parts[at('other')!]).toMatchObject({
    inner: [],
    outer: [['x', { spec: './x.js', name: 'x' }]],
  });
  expect(out.exports.get('renamed')).toBe('other');
  expect(splitParts(ts, 'var a = []; a.push(1); export { a };')).toBeNull();
});
