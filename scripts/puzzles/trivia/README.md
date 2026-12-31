# Trivia content

Sources shared by Fits Both, Fact Pairs, Fill the List, and Missing Countries.

- `facts.json` is a snapshot of open data: borders and regions from [Natural Earth](https://www.naturalearthdata.com/about/terms-of-use/) (public domain), capitals, areas, and elements from [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) (CC0), and populations from the [World Bank](https://data.worldbank.org/indicator/SP.POP.TOTL) (CC BY 4.0).
- `facts.ts` corrects that snapshot and adds reviewed groups such as languages and memberships.
- `pairs.txt` and `lists.txt` hold reviewed pairs and lists.

## Refresh

1. `pnpm puzzles trivia-facts` shows what changed upstream. Add `--yes` to save it, and review the diff.
2. `pnpm puzzles trivia-check` lists pairs that Wikidata doesn't confirm.
3. Rerun `pnpm puzzles <slug> --yes` for each game. If the number of files changes, update the count in that game's `game.tsx`.

Downloads are cached in `node_modules/.cache/zolvery/sources`. Delete that folder to fetch fresh data.
