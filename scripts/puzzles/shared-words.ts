// Writes the dictionary that `sharedWords()` gives games made on Zolvery.
import { writeFileSync } from 'node:fs';
import { gatherWords, packWords, wordNotice } from './wordlist';

const OUT = 'packages/kit/src/play/dictionary.ts';
const LICENSE = 'docs/words-LICENSE.md';

// Rarer words of six and seven letters would nearly triple the size of every game using it.
const { shortest, longest, common, rare } = gatherWords({ rarest: 5 });
const text = packWords(common, shortest, longest) + packWords(rare, shortest, longest);
const { source, notice } = wordNotice();
console.log(
  `${common.length} common and ${rare.length} rarer words, ${Math.round(text.length / 1024)} KB`,
);
if (process.argv.includes('--yes')) {
  // Bundles drop comments, so the notice travels inside the data.
  const carried = notice.trim().replace(/\s+/g, ' ');
  writeFileSync(
    OUT,
    `// Written by \`pnpm puzzles shared-words\`. See ${LICENSE}.\n\n/** A license notice on the first line, then words for \`tieredWords(text, 3, 5)\`. */\nexport const DICTIONARY: string = ${JSON.stringify(`${carried}\n${text}`)};\n`,
  );
  writeFileSync(
    LICENSE,
    `# Shared dictionary\n\n\`packages/kit/src/play/dictionary.ts\`, which \`sharedWords()\` reads, holds words of 3 to 7 letters ${source} Abbreviations, names, and offensive entries were removed. Of six and seven letters it keeps only familiar words. \`pnpm puzzles shared-words\` builds it from the lists of other games here.\n\n${notice}`,
  );
  console.log(`Wrote ${OUT}`);
} else console.log(`Dry run. Add --yes to write ${OUT}`);
