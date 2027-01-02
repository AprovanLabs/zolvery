<p align="center">
  <img src="docs/media/logo.svg" alt="Zolvery logo" width="88" height="88">
</p>

<h1 align="center">Zolvery</h1>

<p align="center">
  <b>150+ free games, from solitaire to hockey.</b><br>
  An open-source site of board games, puzzles, and more.<br>
  Play in your browser, alone or with friends. No ads.
</p>

<p align="center">
  <a href="https://zolvery.com"><b>Play at zolvery.com</b></a> ·
  <a href="#features">Features</a> ·
  <a href="#run-it-locally">Run it locally</a> ·
  <a href="#write-a-game">Write a game</a>
</p>

<table>
  <tr>
    <td width="50%" align="center" valign="top">
      <a href="https://zolvery.com/play/royal-game-of-ur"><img src="docs/media/royal-game-of-ur.gif" alt="Two players moving pieces around the Royal Game of Ur board" width="100%"></a><br>
      <b>Royal Game of Ur</b><br>
      <sub>Race your pieces home on a 4,500-year-old board.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <a href="https://zolvery.com/play/afterletter"><img src="docs/media/afterletter.gif" alt="Spelling PLANET and MUSIC in Afterletter as used letters change" width="100%"></a><br>
      <b>Afterletter</b><br>
      <sub>Every letter you use turns into the next one.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%" align="center" valign="top">
      <a href="https://zolvery.com/play/hockey"><img src="docs/media/hockey.gif" alt="A three-on-three hockey game ending in a one-timer goal" width="100%"></a><br>
      <b>Hockey</b><br>
      <sub>Pass across the ice and beat the goalie.</sub>
    </td>
    <td width="50%" align="center" valign="top">
      <a href="https://zolvery.com/play/cabbage-watch"><img src="docs/media/cabbage-watch.gif" alt="Gardeners blocking and nudging goats away from cabbages" width="100%"></a><br>
      <b>Cabbage Watch</b><br>
      <sub>Keep the goats off the cabbages.</sub>
    </td>
  </tr>
</table>

## Features

- **Online multiplayer.** Open a private table and invite friends with a link. Friends can join a casual table as guests with just a name, and in most games computer players can fill empty seats.
- **Find players and friends lists.** On the zolvery.com website, signed-in players can [find others to play with](docs/matchmaking.md) and keep a private [friends list](apps/server/src/friends/README.md).
- **Pass and play.** Take turns on one device in board games like Backgammon and Mancala. Party games such as Charades are built for a group sharing a screen.
- **Live and turn-based.** Play live while everyone is online, or choose turn-based and take up to three days per move. You can turn on notifications for invites and for when it's your turn.
- **Chat play with link previews.** After your turn, send a link back to the group chat. Its preview shows whose turn it is, and in many games the score and the board too.
- **Daily puzzles.** Many games have something new each day, shared by everyone. You can play without an account, or sign in to join the leaderboard.
- **AI game building (beta).** Describe a game and AI builds a playable version you can keep changing. On zolvery.com it's open to invited makers for now.
- **Self-hosting.** The whole site runs in one Docker container with SQLite, capped at 200 MB of memory.
- **Open source.** The code is [MIT licensed](LICENSE), and every game is a TypeScript file in this repository.

You can also play against the computer at three difficulty levels, or save games to [play offline](apps/web/pwa/README.md).

## Play with friends

<p align="center">
  <img src="docs/media/multiplayer.webp" alt="A turn-based checkers game waiting on Theo, the choice between Live and Turn-based play, and the link preview showing the board and that it's Theo's turn" width="800">
</p>

Pick **Live** to play together right now, or **Turn-based** to play whenever each of you has a minute. In most casual two-player games, if you have the first turn you can move before your friend accepts. Each move reaches your friend right away, and they can turn on notifications for when it's their turn. **Share table link** in the table's details shares a fresh link, so the [preview](apps/server/src/previews/README.md) in the chat shows the latest position. Tapping it opens the game.

Real-time games like Hockey are always live. Hosting a live table takes a free account. [How online tables work](apps/server/src/tables/README.md).

## More games

<table>
  <tr>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/klondike-solitaire"><img src="docs/media/klondike-solitaire.webp" alt="A game of Klondike Solitaire in progress" width="100%"></a><br>
      <b>Klondike Solitaire</b><br>
      <sub>The classic card game for one.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/samewind"><img src="docs/media/samewind.webp" alt="Two sailboats among fish and rocks on a grid" width="100%"></a><br>
      <b>Tandem Sails</b><br>
      <sub>The same wind moves both boats.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/crowflight"><img src="docs/media/crowflight.webp" alt="A route from Houston to San Francisco on a map" width="100%"></a><br>
      <b>Crowflight</b><br>
      <sub>Plan the shortest trip from memory.</sub>
    </td>
  </tr>
  <tr>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/judge-by-eye"><img src="docs/media/judge-by-eye.webp" alt="Two cups of water about to be poured into a tank" width="100%"></a><br>
      <b>Keen Eye</b><br>
      <sub>Fill the tank to the line by eye.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/crokinole"><img src="docs/media/crokinole.webp" alt="A round wooden crokinole board with discs on it" width="100%"></a><br>
      <b>Crokinole</b><br>
      <sub>Flick discs at the center.</sub>
    </td>
    <td width="33%" align="center" valign="top">
      <a href="https://zolvery.com/play/toad-and-thistle"><img src="docs/media/toad-and-thistle.webp" alt="A garden grid of bees, toads, and snails scoring points" width="100%"></a><br>
      <b>Toad and Thistle</b><br>
      <sub>Lay out a garden for toads and bees.</sub>
    </td>
  </tr>
</table>

<p align="center"><a href="https://zolvery.com">See all the games on zolvery.com</a></p>

## AI game building (beta)

<p align="center">
  <img src="docs/media/ai-editor.webp" alt="The Zolvery editor with a request for a change typed beside a playable board" width="800">
</p>

Describe the game you have in mind and AI writes it. Then ask for changes in plain words and try each one before you keep it. The code is always one tab away, and the server runs its publishing checks on every result.

On zolvery.com the editor and AI building are limited to invited makers during the beta. You can run both on your own copy with an OpenRouter API key. [AI help settings](apps/server/src/assist/README.md).

## Run it locally

You need Node 24 and pnpm 9.

```sh
git clone https://github.com/AprovanLabs/zolvery.git
cd zolvery
corepack enable
pnpm install
pnpm dev
```

Open http://localhost:5173. The development server lets you sign in with any lowercase name. Restart it after changing a game or server code.

To try the editor and AI building, start it as a moderator. `ZOLVERY_AI_FAKE=1` stands in for a real model, or you can set `OPENROUTER_API_KEY`.

```sh
# Sign in as dev
ZOLVERY_MODERATOR=dev@example.test ZOLVERY_AI_FAKE=1 pnpm dev
```

| Command      | What it does                                      |
| ------------ | ------------------------------------------------- |
| `pnpm check` | Runs lint, type checks, unit tests, and the build |
| `pnpm build` | Builds the site, server, and games into `dist/`   |
| `pnpm start` | Serves the build on port 3700                     |
| `pnpm e2e`   | Runs the browser tests against the build          |

The [development notes](docs/development.md) cover tests, CI, and how the pieces fit together.

## Write a game

A game is one `game.tsx` file that holds its rules and a React view. Zolvery takes care of online tables, daily schedules, and leaderboards. Add a folder under `games/` to try one locally.

```tsx
import { Board, Button, defineGame, refuse, Seats, type ViewProps } from 'zolvery';

export const game = defineGame({
  name: 'Pig',
  seats: [2, 4],
  setup: ({ seats }) => ({ scores: Array<number>(seats).fill(0), turn: 0, pot: 0 }),
  turn: (s) => s.turn,
  moves: {
    roll(s, _, { random }) {
      const d = random.die();
      if (d > 1) {
        s.pot += d;
        return;
      }
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
    hold(s) {
      if (!s.pot) refuse('Roll first');
      s.scores[s.turn] += s.pot;
      s.pot = 0;
      s.turn = (s.turn + 1) % s.scores.length;
    },
  },
  end: (s) => {
    const seat = s.scores.findIndex((n) => n >= 100);
    return seat < 0 ? null : { winners: [seat] };
  },
  bot: (s) => (s.pot >= 20 ? ['hold'] : ['roll']),
  boards: {
    wins: {
      title: 'Wins',
      period: 'week',
      keep: 'sum',
      forfeits: true,
      score: (_, f) => (f.won ? 1 : 0),
    },
  },
});

export default function View({ state, move, myTurn }: ViewProps<typeof game>) {
  return (
    <Board>
      <Seats scores={state.scores} />
      <p>Pot: {state.pot}</p>
      <Button primary disabled={!myTurn} onClick={() => move('roll')}>
        Roll
      </Button>
      <Button disabled={!myTurn} onClick={() => move('hold')}>
        Hold
      </Button>
    </Board>
  );
}
```

Only `name`, `setup`, `moves`, and the view are required. Rules run in a deterministic sandbox, and the view runs in an isolated frame with no network access.

- [`packages/kit/src/api.ts`](packages/kit/src/api.ts) documents every option.
- The [maker's guide](packages/kit/src/maker/guide.md) has recipes for common kinds of games.
- [`DESIGN.md`](DESIGN.md) describes the look.
- [More on writing games](docs/development.md#write-a-game), including teams, real-time play, and daily content.

## Host your own

Build the container image from `deploy/Dockerfile` and run it with Docker Compose behind a reverse proxy. By default everything is stored in one volume, using SQLite. The [hosting guide](deploy/README.md#run-it-yourself) walks through it and lists every setting.

Accounts need an [Amazon Cognito user pool](apps/server/src/auth/README.md). Without one, visitors play as guests: they can play locally, try daily puzzles, and host turn-based games, but hosting live tables, joining leaderboards, and using the editor need an account.

## Support

<a href="https://buymeacoffee.com/aprovan"><img src="docs/media/buy-me-a-coffee.svg" alt="Buy me a coffee" width="178" height="50"></a>

## License

Zolvery is released under the [MIT license](LICENSE). Some games include word lists or other data under their own terms, listed in a `LICENSE.md` in the game's folder. The dictionary that games made on Zolvery share comes from ESDB under [its own license](docs/words-LICENSE.md). Fonts use the [SIL Open Font License](docs/fonts-OFL.txt), and sounds are CC0 recordings [listed by source](apps/web/src/app/sounds/sources.json). The Buy Me a Coffee logo and button belong to Buy Me a Coffee.
