import { createLanguage, type LanguageCalls } from './language';

const ready = fetch('/api/maker/types').then(async (r) => {
  if (!r.ok) throw new Error('Types are unavailable');
  return createLanguage(await r.json());
});
ready.catch(() => {});

addEventListener('message', async ({ data: { id, call, input } }) => {
  try {
    const lang = await ready;
    const run = lang[call as keyof LanguageCalls] as (i: unknown) => unknown;
    postMessage({ id, value: run(input) });
  } catch (e) {
    postMessage({ id, error: String(e) });
  }
});
