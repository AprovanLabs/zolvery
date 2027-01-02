// The setup screen before a game: what is waiting, today's game, and choices for a new one.
import { useEffect, useMemo, useState } from 'react';
import { type Actor, can, type GameDetail, playersOf } from 'zolvery/platform';
import { useLoad } from '../app/api';
import type { GameSlot } from '../app/features';
import { recall, remember } from '../app/memory';
import { Slot } from '../app/registry';
import { navigate } from '../app/router';
import type { HostSource, LobbySource, Unfinished } from '../app/sources';
import { Button, GameIcon, Section, SwitchRow, Tabs } from '../app/ui';
import { discarding } from './ending';
import { LOCAL } from './local';
import { type Choices, choicesFor, choicesOf, playPath, setupFor, summarize } from './model';
import { ResumeList, ResumeRow } from './resume';
import { hasChoices, SettingsForm, SetupForm } from './setup';

export type Source = HostSource | LobbySource;
export const isLobby = (s: Source): s is LobbySource => 'lobby' in s;
export const setupKey = (slug: string) => `setup.${slug}`;

/** The modes this player may open, with local play after other hosts and before lobbies. */
export function usable(game: GameDetail, actor: Actor, offered: Source[], local: HostSource) {
  if (!can(actor, 'game.play', game)) return [];
  return [...offered.filter((s) => !isLobby(s)), local, ...offered.filter(isLobby)].filter((s) =>
    s.offers(game, actor),
  );
}

const exists = (s: Source, game: GameDetail, open: Source[]) =>
  open.includes(s) || (!game.hidden && !!s.exists?.(game));

/** Whether a game has anything to show before it starts. */
export function hasEntry(game: GameDetail, offered: Source[], usable: Source[]) {
  const open = usable.filter((s) => isLobby(s) || !s.linked || s.exists);
  if (!open.length) return false;
  if (open.some(isLobby)) return true;
  const all = new Set([...open, ...offered.filter((s) => exists(s, game, open))]);
  if (all.size > 1) return true;
  const only = open[0] as HostSource;
  return !only.card && hasChoices(game.manifest, only.id !== LOCAL);
}

// Whether the next match opened from here should be new. A reload resumes instead.
let freshNext: string | null = null;
export function enter(slug: string, mode: string, fresh = false, more?: Record<string, string>) {
  const to = playPath(slug, mode, more);
  freshNext = fresh ? to : null;
  navigate(to);
}
export const wantsFresh = () =>
  freshNext !== null && freshNext === location.pathname + location.search;
export const entered = () => {
  freshNext = null;
};

type Waiting = Unfinished & { source: HostSource };

export function Entry({
  slot,
  offered,
  open,
  offline,
  lobby: wanted,
}: {
  slot: GameSlot;
  offered: Source[];
  open: Source[];
  offline: boolean;
  /** A lobby the address asked for. */
  lobby?: string;
}) {
  const { game } = slot;
  const { manifest, slug } = game;
  const hosts = open.filter((s): s is HostSource => !isLobby(s));
  const plain = hosts.filter((s) => !s.card && !s.linked);
  const lobbies = open.filter(isLobby);
  const local = plain.find((s) => s.id === LOCAL);
  const ranked = plain.find((s) => s.id !== LOCAL);

  const [saved, setSaved] = useState(() => recall<Choices>(setupKey(slug)));
  const [counts, setCounts] = useState(() => recall<boolean>(`ranked.${slug}`) !== false);
  const [way, setWay] = useState(() => wanted ?? (plain.length ? LOCAL : lobbies[0]?.id));
  const [touched, setTouched] = useState(!!wanted);
  const [leads, setLeads] = useState<Record<string, boolean>>({});

  const waiting = useLoad(`${slug}:${plain.map((s) => s.id)}`, async () => {
    const found = await Promise.all(
      plain.map(async (source): Promise<Waiting | null> => {
        const u = await source.unfinished?.(game).catch(() => null);
        return u ? { ...u, source } : null;
      }),
    );
    return found.filter((w) => w !== null).sort((a, b) => b.at - a.at);
  });
  const [gone, setGone] = useState<Waiting[]>([]);
  const left = waiting.status === 'ready' ? waiting.data.filter((w) => !gone.includes(w)) : [];

  const lobby = lobbies.find((l) => l.id === way);
  // A guest choosing a table is asked to sign in once, by the lobby.
  const cards = offered.filter(
    (s): s is HostSource =>
      !isLobby(s) && !!s.card && exists(s, game, open) && (!lobby || open.includes(s)),
  );
  const free = choicesFor(manifest, saved, !local);
  const shared = !!local && free.count > 1 && free.opponent === 'person';
  const host = ranked && (counts || !local) && !shared ? ranked : (local ?? ranked);
  const choices = useMemo(
    () => choicesFor(manifest, saved, host?.id !== LOCAL),
    [manifest, saved, host],
  );
  const setup = useMemo(() => setupFor(choices), [choices]);
  const choose = (next: Choices) => {
    setTouched(true);
    remember(setupKey(slug), next);
    setSaved(next);
  };

  // One primary action: a match to continue, then a card, then a new game.
  const resume = !touched && left.length > 0;
  const lead = resume || touched ? undefined : cards.find((c) => leads[c.id] ?? open.includes(c));
  const primary = !resume && !lead;
  const kind = primary ? 'primary' : 'secondary';

  const ways = [
    ...(plain.length ? [{ id: LOCAL, label: 'Local', icon: 'person' as const }] : []),
    ...lobbies.map((l) => ({ id: l.id, label: l.label, icon: 'people' as const })),
  ];
  const practice = !!manifest.daily && !manifest.daily.optional;
  const title = lobby && ways.length === 1 ? lobby.label : practice ? 'Practice' : 'New game';
  const form = hasChoices(manifest, !local);

  return (
    <div className="entry">
      <header className="entry-head" data-replay="show">
        <GameIcon src={game.icon} name={manifest.name} size={64} />
        <div>
          <h2>{manifest.name}</h2>
          {manifest.description && <p>{manifest.description}</p>}
          <div className="entry-meta">
            <small>{playersOf(manifest).label}</small>
            <Slot name="setup.actions" props={slot} off={offline} />
            <Slot name="game.staff" props={slot} off={offline} />
          </div>
        </div>
      </header>
      <Slot name="setup.tags" props={slot} off={offline} />

      {left.length > 0 && (
        <ResumeList label="Unfinished games" replay="show">
          {left.map((w, i) => {
            const was = choicesOf(manifest, w.setup);
            const what =
              w.source.id !== LOCAL
                ? `${w.source.label.toLowerCase()} game`
                : practice
                  ? 'practice'
                  : left.length > 1
                    ? 'casual game'
                    : 'game';
            const { discard } = w;
            const says = w.source.ranks
              ? "This game ends without a result and won't count on the leaderboard."
              : "You'll lose your progress in this game.";
            return (
              <ResumeRow
                key={w.source.id}
                to={playPath(slug, w.source.id)}
                what={what}
                end={
                  discard &&
                  discarding(what, says, async () => {
                    await discard();
                    setGone((g) => [...g, w]);
                  })
                }
                about={summarize(manifest, was)}
                at={w.at}
                primary={resume && i === 0}
                onOpen={() => {
                  remember(setupKey(slug), was);
                }}
              />
            );
          })}
        </ResumeList>
      )}
      <Slot name="setup.waiting" props={slot} off={offline} />

      {cards.map((c) => (
        <Card
          key={c.id}
          source={c}
          game={game}
          offered={open.includes(c)}
          primary={lead === c}
          onLead={(on) => setLeads((l) => (l[c.id] === on ? l : { ...l, [c.id]: on }))}
        />
      ))}

      {ways.length > 0 && (
        <Section title={title} implied={title === 'New game'} replay="show">
          <div className="entry-new">
            {ways.length > 1 && (
              <Tabs
                segmented="fill"
                label="How to play"
                value={way ?? LOCAL}
                tabs={ways}
                onChange={(w) => {
                  setTouched(true);
                  setWay(w);
                }}
              />
            )}
            {lobby ? (
              <lobby.lobby
                {...slot}
                mode={lobby.id}
                setup={setup}
                primary={primary}
                settings={
                  <SettingsForm
                    fold
                    manifest={manifest}
                    defs={manifest.settings}
                    value={choices.settings}
                    onChange={(settings) => choose({ ...choices, settings })}
                  />
                }
              />
            ) : (
              host && (
                <>
                  {!form && practice && (
                    <p className="muted">Play as often as you like. Practice doesn't count.</p>
                  )}
                  <div className="options">
                    <SetupForm
                      manifest={manifest}
                      value={choices}
                      onChange={choose}
                      online={!local}
                      speed
                    />
                    {ranked && local && !shared && (
                      <SwitchRow
                        label="Ranked"
                        hint={counts ? 'Your result counts on the leaderboard.' : 'Just for fun.'}
                        on={counts}
                        onChange={(on) => {
                          setTouched(true);
                          remember(`ranked.${slug}`, on);
                          setCounts(on);
                        }}
                      />
                    )}
                    <Slot name="game.preferences" props={slot} off={offline} />
                  </div>
                  <Button kind={kind} onClick={() => enter(slug, host.id, true)}>
                    {practice ? 'Start practice' : 'Start game'}
                  </Button>
                </>
              )
            )}
          </div>
        </Section>
      )}
      <Slot name="setup.more" props={slot} off={offline} />
    </div>
  );
}

function Card({
  source,
  game,
  offered,
  primary,
  onLead,
}: {
  source: HostSource;
  game: GameDetail;
  offered: boolean;
  primary: boolean;
  onLead: (on: boolean) => void;
}) {
  const [on, setOn] = useState(offered);
  useEffect(() => onLead(on), [on]);
  const C = source.card!;
  return (
    <C
      game={game}
      offered={offered}
      primary={primary}
      lead={setOn}
      open={(fresh) => enter(game.slug, source.id, fresh)}
    />
  );
}
