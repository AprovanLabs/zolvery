// Bakes outlines from the kit's fonts for link previews, which the server
// draws without a font library. Run only when the fonts change:
//   npm install --no-save fontkit@2 && node scripts/glyphs.mjs
import { writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';
import { openSync } from 'fontkit';

const FACES = {
  display: ['bricolage-grotesque', { wght: 750, opsz: 48 }],
  body: ['dm-sans', { wght: 650, opsz: 24 }],
};
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => String.fromCodePoint(a + i));
const CHARS = [...range(0x20, 0x7e), ...range(0xa1, 0xff), ...'Œœ–—‘’“”•…−'].filter(
  (c) => c !== '\u00ad',
);
const KERNED = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,:;\'"-!?'];

// Commands: 0 move, 1 line, 2 curve, 3 close. Numbers are deltas in font units.
function bake([file, axes]) {
  const font = openSync(`packages/kit/src/fonts/${file}.woff2`).getVariation(axes);
  const glyphs = {};
  const advance = {};
  for (const ch of CHARS) {
    if (!font.hasGlyphForCodePoint(ch.codePointAt(0))) continue;
    const g = font.glyphForCodePoint(ch.codePointAt(0));
    const out = [Math.round(g.advanceWidth)];
    advance[ch] = g.advanceWidth;
    let x = 0;
    let y = 0;
    const put = (args) => {
      for (let i = 0; i < args.length; i += 2) {
        const [nx, ny] = [Math.round(args[i] / 2), Math.round(args[i + 1] / 2)];
        out.push(nx - x, ny - y);
        [x, y] = [nx, ny];
      }
    };
    for (const { command, args } of g.path.commands) {
      if (command === 'moveTo') out.push(0);
      else if (command === 'lineTo') out.push(1);
      else if (command === 'quadraticCurveTo') out.push(2);
      else if (command === 'closePath') out.push(3);
      else throw new Error(`Unexpected ${command}`);
      put(args);
    }
    glyphs[ch] = out;
  }
  const kern = {};
  for (const a of KERNED)
    for (const b of KERNED) {
      const run = font.layout(a + b, { liga: false, calt: false });
      if (run.glyphs.length !== 2) continue;
      const k = Math.round(run.positions[0].xAdvance - advance[a]);
      if (Math.abs(k) >= 15) kern[a + b] = k;
    }
  return { cap: font.capHeight, glyphs, kern };
}

const all = Object.fromEntries(Object.entries(FACES).map(([k, f]) => [k, bake(f)]));
const data = deflateSync(JSON.stringify(all), { level: 9 }).toString('base64');
writeFileSync(
  'apps/server/src/previews/glyphs.ts',
  `// Outlines of Bricolage Grotesque and DM Sans (docs/fonts-OFL.txt), made by scripts/glyphs.mjs.\nexport const GLYPHS =\n  '${data}';\n`,
);
console.log(
  data.length,
  Object.values(all).map((f) => Object.keys(f.kern).length),
);
