// Adds or replaces a shared package kept in vendor/. See vendor/README.md.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

const [from, expected, note] = process.argv.slice(2);
if (!from || (expected && !/^[0-9a-f]{64}$/.test(expected))) {
  console.error(
    'Usage: pnpm vendor <https URL or path of a .tgz> [sha256] [source of a local build]',
  );
  process.exit(2);
}
const fail = (why) => {
  console.error(why);
  process.exit(1);
};

const remote = from.startsWith('https://');
let bytes;
if (remote) {
  const res = await fetch(from);
  if (!res.ok) fail(`${from} answered ${res.status}`);
  bytes = Buffer.from(await res.arrayBuffer());
} else bytes = readFileSync(from);

const sha256 = createHash('sha256').update(bytes).digest('hex');
if (expected && sha256 !== expected) fail(`Expected SHA-256 ${expected}, got ${sha256}`);

const file = basename(remote ? new URL(from).pathname : from);
if (!/^[\w.-]+\.tgz$/.test(file)) fail(`${file} is not a .tgz file name`);

const read = (p) => JSON.parse(readFileSync(p, 'utf8'));
const write = (p, v) => writeFileSync(p, `${JSON.stringify(v, null, 2)}\n`);

const scratch = mkdtempSync(join(tmpdir(), 'zolvery-vendor-'));
let pkg;
try {
  writeFileSync(join(scratch, file), bytes);
  pkg = JSON.parse(
    execFileSync('tar', ['-xzOf', join(scratch, file), 'package/package.json'], {
      encoding: 'utf8',
    }),
  );
} finally {
  rmSync(scratch, { recursive: true, force: true });
}

const list = read('vendor/packages.json');
const old = list[pkg.name];
if (old && old.file !== file) rmSync(join('vendor', old.file), { force: true });
writeFileSync(join('vendor', file), bytes);
list[pkg.name] = {
  version: pkg.version,
  file,
  source: remote ? from : (note ?? 'local build'),
  sha256,
};
write('vendor/packages.json', list);

const manifests = [
  'package.json',
  ...['apps', 'packages'].flatMap((d) =>
    readdirSync(d)
      .map((p) => join(d, p, 'package.json'))
      .filter(existsSync),
  ),
];
let used = false;
for (const m of manifests) {
  const json = read(m);
  const before = JSON.stringify(json);
  for (const k of ['dependencies', 'devDependencies'])
    if (json[k]?.[pkg.name]) {
      json[k][pkg.name] = pkg.version;
      used = true;
    }
  if (m === 'package.json') {
    json.pnpm ??= {};
    json.pnpm.overrides = { ...json.pnpm.overrides, [pkg.name]: `file:vendor/${file}` };
  }
  if (JSON.stringify(json) !== before) write(m, json);
}
execFileSync('pnpm', ['install'], { stdio: 'inherit' });
console.log(`${pkg.name}@${pkg.version} is in vendor/${file} (SHA-256 ${sha256})`);
if (!used) console.log(`Add "${pkg.name}": "${pkg.version}" to each package.json that uses it.`);
