import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { GUEST } from './can';
import { type PageReader, prerenderedPage, prerenderPages } from './prerender';
import type { PrivacyContact } from './privacy';
import { VOICE_READERS } from './voice';

const reader = (privacy: object): PageReader => ({
  actor: GUEST,
  signIn: true,
  privacy: { contact: null, ...privacy } as PrivacyContact,
});

/** Every value each field of `PrivacyContact` can hold, read from its type. */
function fields(): Record<string, unknown[] | string> {
  const file = fileURLToPath(new URL('./privacy.ts', import.meta.url));
  const program = ts.createProgram([file], {
    strict: true,
    noEmit: true,
    skipLibCheck: true,
    types: [],
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  });
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(program.getSourceFile(file)!)!;
  const type = checker.getDeclaredTypeOfSymbol(
    checker.getExportsOfModule(module).find((s) => s.name === 'PrivacyContact')!,
  );
  const out: Record<string, unknown[] | string> = {};
  for (const prop of checker.getPropertiesOfType(type)) {
    const t = checker.getNonNullableType(checker.getTypeOfSymbol(prop));
    const values: unknown[] = [];
    out[prop.name] = values;
    for (const u of t.isUnion() ? t.types : [t]) {
      if (u.isStringLiteral() || u.isNumberLiteral()) values.push(u.value);
      else if (checker.typeToString(u) === 'true') values.push(true);
      else if (checker.typeToString(u) !== 'false') out[prop.name] = checker.typeToString(t);
    }
  }
  return out;
}

it('prerenders every value of every field of PrivacyContact', () => {
  // These two have handling of their own.
  const { contact, plans, ...rest } = fields();
  expect(contact).toBeDefined();
  expect(plans).toEqual([true]);
  for (const [name, values] of Object.entries(rest)) {
    const fix = `List the values of PrivacyContact.${name} in PRIVACY_CHOICES in prerender.ts`;
    expect(values, fix).toBeInstanceOf(Array);
    const show = (r: PageReader) =>
      `<p>${JSON.stringify((r.privacy as unknown as Record<string, unknown>)[name] ?? null)}</p>`;
    const built = prerenderPages(['/'], (_, r) => show(r));
    for (const v of values as unknown[]) {
      const r = reader({ [name]: v });
      expect(prerenderedPage(built, '/', r, String), `${fix} (${v})`).toBe(show(r));
    }
  }
});

it('fits together parts that depend on different things', () => {
  type Facts = PrivacyContact & { one?: true; two?: true };
  const show = ({ privacy, signIn }: PageReader) => {
    const f = privacy as Facts;
    return [
      '<main><h2>Policy</h2>',
      `<p>${f.contact ? (f.contact.email ? 'mail' : 'link') : 'none'}</p>`,
      '<p>same</p>',
      f.voice ? `<h3>Voice</h3><p>${VOICE_READERS[f.voice]}</p>` : '',
      f.voice && f.voiceTotals ? '<p>totals</p>' : '',
      '<p>between</p>',
      `<p>${f.widgets || f.one ? 'either' : 'neither'}</p>`,
      f.one && !f.two && signIn ? '<ul><li>mixed</li></ul>' : '',
      f.two ? '<p>two</p>' : '',
      '</main>',
    ].join('');
  };
  const built = prerenderPages(['/'], (_, r) => show(r));
  const voices = [undefined, ...Object.keys(VOICE_READERS)];
  for (const voice of voices)
    for (let n = 0; n < 32; n++) {
      const on = (bit: number, name: string) => (n & bit ? { [name]: true } : {});
      const r = {
        ...reader({
          ...(voice ? { voice } : {}),
          ...on(1, 'voiceTotals'),
          ...on(2, 'widgets'),
          ...on(4, 'one'),
          ...on(8, 'two'),
        }),
        signIn: !!(n & 16),
      };
      expect(prerenderedPage(built, '/', r, String)).toBe(show(r));
    }
  expect(prerenderedPage(built, '/', reader({ voice: 'unknown' }), String)).toBeNull();
});

const all = (names: string[]) => Object.fromEntries(names.map((n) => [n, true]));
const many = Array.from({ length: 16 }, (_, i) => `fact${i}`);
const told = (r: PageReader) =>
  many.filter((name) => (r.privacy as unknown as Record<string, unknown>)[name]);

it('keeps neighboring sections apart, however many there are', () => {
  const show = (r: PageReader) =>
    `<h2>Policy</h2>${told(r)
      .map((name) => `<h3>${name}</h3><ul><li>About ${name}</li></ul>`)
      .join('')}<p>End</p>`;
  let renders = 0;
  const built = prerenderPages(['/'], (_, r) => {
    renders++;
    return show(r);
  });
  // Every combination of these alone would be 65,536.
  expect(renders).toBeLessThan(5000);
  expect(built.pieces.join('').length).toBeLessThan(2 * show(reader(all(many))).length);
  for (let n = 0; n < 50; n++) {
    const r = reader(all(many.filter((_, i) => (i * 7 + n * 13 + ((i * n) % 5)) % 3 === 0)));
    expect(prerenderedPage(built, '/', r, String)).toBe(show(r));
  }
  for (const r of [reader({}), reader(all(many))])
    expect(prerenderedPage(built, '/', r, String)).toBe(show(r));
});

it('refuses one part that depends on too many things at once', () => {
  const show = (r: PageReader) => `<p>${told(r).join(' ')}</p>`;
  expect(() => prerenderPages(['/policy'], (_, r) => show(r))).toThrow(
    /\/policy would need 65536 prerendered versions.*fact0, fact1/,
  );
});
