# zolvery CLI

Work on a game in a local folder with your own editor or coding agent. `pnpm build` writes the CLI to `dist/cli.mjs`, and `pnpm zolvery` runs it.

```sh
zolvery new my-game --template dice
zolvery dev my-game                          # the editor, on your local files
zolvery test my-game --json                  # the same checks publishing runs
zolvery login --server https://example.com
zolvery push my-game                         # shows what would change
zolvery push my-game --yes                   # saves a draft
zolvery push my-game --publish --yes         # saves and publishes
zolvery push my-game --publish --reset --yes # also starts leaderboards fresh
zolvery list
zolvery pull <id> my-game
```

Create a token at `/make/tokens`. A `drafts` token can save drafts, and a `publish` token can also publish. `login` stores it in `~/.config/zolvery/credentials.json`. Set `ZOLVERY_SERVER` and `ZOLVERY_TOKEN` to skip that.

Changing a leaderboard's order, or anything else that makes old results incomparable, starts that leaderboard fresh on publish. The dry run warns about it.

The CLI keeps the link to the draft and type declarations in `.zolvery/`, and writes a `tsconfig.json` when there is none. `push` refuses to overwrite changes made elsewhere unless you add `--force`.
