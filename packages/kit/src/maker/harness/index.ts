// Runs a game's tests inside the sandbox. Built once into `KitBuild.harness`.
import { attachData, type DataFiles } from '../../runtime/rules';
import { SyncPromise, settleNow } from './promise';

export { expect } from './expect';

type Hook = () => unknown;
interface Suite {
  name: string;
  parent: Suite | null;
  before: Hook[];
  after: Hook[];
  beforeAll: Hook[];
  afterAll: Hook[];
  skip: boolean;
}
interface Case {
  name: string;
  fn: Hook;
  suite: Suite;
}

const suite = (name: string, parent: Suite | null, skip = false): Suite => ({
  name,
  parent,
  before: [],
  after: [],
  beforeAll: [],
  afterAll: [],
  skip: skip || !!parent?.skip,
});

const root = suite('', null);
let current = root;
const cases: Case[] = [];
const MAX_CASES = 200;

const chain = (s: Suite): Suite[] => (s.parent ? [...chain(s.parent), s] : [s]);

function each<T extends (name: string, fn: any) => void>(add: T) {
  return (table: any[]) => (name: string, fn: (...args: any[]) => unknown) => {
    table.forEach((row, i) => {
      const args = Array.isArray(row) ? row : [row];
      let k = 0;
      const label = name
        .replace(/%[sdifjoO#%]/g, (m) =>
          m === '%%' ? '%' : m === '%#' ? String(i) : String(args[k++]),
        )
        .replace(/\$(\w+)/g, (_, key) => String(row?.[key]));
      add(label, () => fn(...args));
    });
  };
}

function describe(name: string, fn: Hook) {
  const outer = current;
  current = suite(name, outer);
  try {
    fn();
  } finally {
    current = outer;
  }
}
describe.skip = (_name: string, _fn: Hook) => {};
describe.each = each(describe);

function it(name: string, fn?: Hook) {
  if (!fn || current.skip) return;
  if (cases.length >= MAX_CASES) throw new Error(`A file can have at most ${MAX_CASES} tests`);
  const path = chain(current)
    .map((s) => s.name)
    .concat(name)
    .filter(Boolean);
  cases.push({ name: path.join(' > '), fn, suite: current });
}
it.skip = (_name: string, _fn?: Hook) => {};
it.todo = it.skip;
it.each = each(it);

export { describe, it, it as test };
export const beforeEach = (f: Hook) => void current.before.push(f);
export const afterEach = (f: Hook) => void current.after.push(f);
export const beforeAll = (f: Hook) => void current.beforeAll.push(f);
export const afterAll = (f: Hook) => void current.afterAll.push(f);

const message = (e: any) => String(e?.message ?? e ?? 'Failed').slice(0, 400);

/** Lists the tests when `index` is null, otherwise runs one. `data` holds the game's data files. */
export function runTests(index: number | null, data?: DataFiles) {
  if (index === null) return cases.map((c) => c.name.slice(0, 200));
  if (data) attachData(null, () => data);
  const c = cases[index];
  const suites = chain(c.suite);
  const call = (hooks: Hook[]) => {
    for (const h of hooks) settleNow(h());
  };
  try {
    call(suites.flatMap((s) => s.beforeAll));
    call(suites.flatMap((s) => s.before));
    try {
      call([c.fn]);
    } finally {
      call(suites.flatMap((s) => s.after).reverse());
    }
    call(suites.flatMap((s) => s.afterAll).reverse());
    return null;
  } catch (e) {
    return message(e) || 'Failed';
  }
}

(globalThis as any).Promise = SyncPromise;
