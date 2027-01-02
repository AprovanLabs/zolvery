import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { commitAt } from './commit';

const A = 'a1'.repeat(20);
const B = 'b2'.repeat(20);
let root: string;
const put = (file: string, text: string) => writeFileSync(join(root, '.git', file), `${text}\n`);

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'commit-'));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

it('finds the commit in the files the image build gets', () => {
  expect(commitAt(root)).toBeNull();
  mkdirSync(join(root, '.git/refs/heads/team'), { recursive: true });
  put('HEAD', A);
  expect(commitAt(root)).toBe(A.slice(0, 12));
  put('HEAD', 'ref: refs/heads/team/x');
  expect(commitAt(root)).toBeNull();
  put('packed-refs', `# pack-refs with: peeled\n${A} refs/heads/team\n${B} refs/heads/team/x`);
  expect(commitAt(root)).toBe(B.slice(0, 12));
  put('refs/heads/team/x', A);
  expect(commitAt(root)).toBe(A.slice(0, 12));
});
