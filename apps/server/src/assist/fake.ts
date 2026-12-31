// A stand-in model for development and browser tests.
import { templateFor } from 'zolvery/templates';
import { ModelError, type ModelProvider } from './provider';

export function fakeProvider(model = 'fake', scale = 1): ModelProvider {
  return {
    model,
    quote: () => 100_000,
    estimate: (_, output) => Math.round(output * 10 * scale),
    async complete(r, signal) {
      await new Promise((ok) => setTimeout(ok, 300));
      signal.throwIfAborted();
      const first = r.turns[0].text;
      const asked = first.slice(first.lastIndexOf('The maker asks:\n') + 16);
      const fresh = first.includes('This draft is an empty starter.');
      const reply = (text: string) => ({
        text,
        cost: Math.round((fresh ? 60_000 : 15_000) * scale),
        truncated: false,
      });
      if (/\bfail\b/i.test(asked)) throw new ModelError("The AI service couldn't answer.");
      if (/\bnothing\b/i.test(asked)) return reply('SUMMARY: There is nothing to change.');
      const file = /<<<FILE (game\.\w+)\n([\s\S]*?)\n>>>END/.exec(first);
      if (!file) return reply('SUMMARY: This game has no entry file.');
      const [, path, body] = file;
      if (/\bbreak\b/i.test(asked))
        return reply(`SUMMARY: Broke the game.\n<<<WRITE ${path}\nconst = 1\n>>>END`);
      const name = /name: '([^']*)'/.exec(body);
      const wanted =
        asked
          .replace(/[^\w ]/g, '')
          .trim()
          .slice(0, 40) || 'Renamed';
      if (fresh) {
        const sample = templateFor(/daily|puzzle/i.test(asked) ? 'daily' : 'dice')!;
        const blocks = Object.entries(sample.files).map(
          ([p, f]) =>
            `<<<WRITE ${p}\n${String(f)
              .replace(/name: '[^']*'/, `name: '${wanted}'`)
              .trimEnd()}\n>>>END`,
        );
        return reply(`SUMMARY: Made ${wanted}.\n${blocks.join('\n')}`);
      }
      if (!name) return reply('SUMMARY: This game has no name to change.');
      return reply(
        `SUMMARY: Renamed the game to ${wanted}.\n<<<EDIT ${path}\n${name[0]}\n=======\nname: '${wanted}'\n>>>END`,
      );
    },
  };
}
