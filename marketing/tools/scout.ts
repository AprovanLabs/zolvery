// Stills of candidate games mid-play, plus their main CSS classes, to help write a spec.
// pnpm marketing tool scout <slug...>   (SEED=3 AHEAD=8)
import { open, quit, WORK, sleep, launch, serve } from 'kit';
import { writeFileSync, mkdirSync } from 'node:fs';
const list = process.argv.slice(2);
const q = [...list];
await Promise.all([0, 1, 2].map(async () => {
  while (q.length) {
    const slug = q.shift()!;
    try {
      const c = await open(slug, { dpr: 1, seed: +(process.env.SEED ?? 1) });
      if (c.manifest.realtime) { await c.btn(/^Start/).first().click({ timeout: 3000 }).catch(() => {}); await sleep(4000); }
      else if (c.manifest.hasBot) await Promise.race([c.ahead(+(process.env.AHEAD ?? 4)), sleep(12000)]);
      await c.still('scout-' + slug);
      const tree = await c.fev(() => {
        const walk = (e: Element, d: number): string => {
          const b = e.getBoundingClientRect();
          const cls = typeof e.className === 'string' ? e.className : e.getAttribute('class') ?? '';
          const line = `${'  '.repeat(d)}${e.tagName.toLowerCase()}${cls ? '.' + cls.trim().split(/\s+/).join('.') : ''} ${Math.round(b.x)},${Math.round(b.y)} ${Math.round(b.width)}x${Math.round(b.height)}`;
          return d > 4 || e.tagName === 'svg' ? line : [line, ...[...e.children].slice(0, 8).map((k) => walk(k, d + 1))].join('\n');
        };
        return walk(document.body, 0);
      });
      writeFileSync(`${WORK}/stills/scout-${slug}.txt`, tree + '\n\n' + (await c.text()) + '\n\n' + JSON.stringify(await c.state()).slice(0, 3000));
      console.log(slug, 'ok');
      await c.close();
    } catch (e: any) { console.log(slug, 'ERR', e.message.slice(0, 200)); }
  }
}));
mkdirSync(WORK + '/review', { recursive: true });
const p = await (await launch()).newPage({ viewport: { width: 1400, height: 900 } });
writeFileSync(WORK + '/scout.html', `<body style="margin:0;display:flex;flex-wrap:wrap;background:#888;gap:4px;font:14px sans-serif">${list.map((s) => `<div style="width:340px;background:#fff">${s}<img src="/w/stills/scout-${s}.png" width=340></div>`).join('')}`);
await p.goto((await serve()) + '/w/scout.html');
await p.screenshot({ path: WORK + '/review/scout.png', fullPage: true });
console.log(WORK + '/review/scout.png');
await quit();
process.exit(0);
