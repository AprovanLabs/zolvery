// Renders the routes marked `prerender`. `build.ts` runs this in a process of its own.
import { writeFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { prerenderLoads, prerenderPages } from 'zolvery/platform';
import { GivenContext, SessionContext } from '../src/app/api';
import { routes } from '../src/app/registry';

const marked = routes.filter((r) => r.prerender);
const built = prerenderPages(
  marked.map((r) => r.path),
  (path, reader) => {
    const { actor, signIn, providers = [] } = reader;
    if (path.includes(':')) throw new Error(`${path} can't be prerendered with a parameter`);
    const C = marked.find((r) => r.path === path)!.prerender!;
    (globalThis as any).location = new URL(path, 'https://zolvery.invalid');
    const session = {
      actor,
      day: '2027-01-01',
      frameOrigin: null,
      signIn,
      ...(providers.length ? { providers: [...providers] } : {}),
      refresh: async () => {},
    };
    try {
      return renderToStaticMarkup(
        <SessionContext.Provider value={session}>
          <GivenContext.Provider value={prerenderLoads(reader)}>
            <C />
          </GivenContext.Provider>
        </SessionContext.Provider>,
      );
    } catch (e) {
      throw new Error(`Prerendering ${path} failed: ${(e as Error).message}`, { cause: e });
    }
  },
);
writeFileSync(process.argv[process.argv.length - 1], JSON.stringify(built));
// Features may leave timers running.
process.exit(0);
