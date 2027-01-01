// Runs a game that declares a `squad`. Kept apart from the engine, so only
// such games carry it. Must run without Date or a host.
import type { Game, SquadStart, StartContext, Strength } from '../api';
import { check } from './check';
import { createGuest } from './engine';
import type { Guest, Manifest, ManifestSquad, MatchConfig } from './protocol';
import { checkSquad, SQUAD, squadControl, squadSetting, withSquad } from './squad';
import { teamNames } from './teams';

function declared(game: Game): ManifestSquad {
  const teams = teamNames(game.teams!);
  check(Array.isArray(teams) && teams.length && game.realtime, 'squad needs teams and realtime');
  const max = Array.isArray(game.seats) ? game.seats[1] : (game.seats ?? 1);
  check(!game.settings || !Object.hasOwn(game.settings, SQUAD), 'The setting squad is taken');
  return checkSquad(game.squad, max / teams.length);
}

/** `createGuest` for a game that may declare a `squad`. */
export function createSquadGuest(game: Game, keys: readonly string[] = []): Guest {
  if (!game || game.squad === undefined) return createGuest(game, keys);
  let q: ManifestSquad;
  try {
    q = declared(game);
  } catch (e) {
    const error = String((e as Error).message);
    return () => ({ ok: false, error });
  }
  let bots: (Strength | null)[] = [];
  const guest = createGuest(
    {
      ...game,
      settings: q.choice ? { [SQUAD]: squadSetting(q), ...game.settings } : game.settings,
      setup(ctx: StartContext) {
        const squad: SquadStart = {
          control: squadControl(q, ctx.settings),
          bots: bots.slice(),
          strength: bots.find((b) => b) ?? 'medium',
        };
        // `personal` is a getter, so the context is extended in place.
        ctx.squad = squad;
        return game.setup(ctx);
      },
    },
    keys,
  );
  return (op, input) => {
    if (op === 'start') {
      const seats = (input as MatchConfig | null)?.seats;
      bots = Array.isArray(seats) ? seats.map((s) => s?.bot ?? null) : [];
    }
    const reply = guest(op, input);
    if (op !== 'describe' || !reply.ok) return reply;
    try {
      return { ok: true, value: withSquad(reply.value as Manifest, q) };
    } catch (e) {
      return { ok: false, error: String((e as Error).message) };
    }
  };
}
