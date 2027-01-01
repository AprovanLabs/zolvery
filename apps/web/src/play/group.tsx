// Who plays a game with a `group`, before and during a match.

import { type ReactNode, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { playerCount, SCORING_NAMES } from 'zolvery/platform';
import {
  dealTeams,
  fewestIn,
  GROUP_NAME,
  type Group,
  type GroupLimits,
  type GroupPlayer,
  isOpen,
  joinedAfter,
  type Manifest,
  type MatchHost,
  moveToTeam,
  type Observation,
  regroupMove,
  resolveGroup,
  type Scoring,
  type Settings,
  shuffleTeams,
  smallestTeam,
  TEAM_LEAST,
  teamSeats,
  teamSizes,
  usualName,
} from 'zolvery/runtime';
import { useObservation } from '../app/GameFrame';
import { BarButton, Button, Dialog, Icon, More, Problem, SelectRow, TextButton } from '../app/ui';
import {
  Disc,
  MoveButton,
  OpenSeat,
  RemoveButton,
  Seat,
  SeatGroup,
  SeatSection,
  TeamSection,
} from './seats';
import './group.css';

const range = (low: number, high: number) =>
  Array.from({ length: Math.max(0, high - low + 1) }, (_, i) => ({
    value: low + i,
    label: String(low + i),
  }));

const given = (p: GroupPlayer) => (p.name === usualName(p.id) ? '' : p.name);

function NameField({
  player,
  usual,
  onChange,
}: {
  player: GroupPlayer;
  usual: string;
  onChange: (name: string) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const shown = player.name === usual ? '' : player.name;
  return (
    <input
      className="group-name"
      aria-label={`Name of ${usual}`}
      placeholder={usual}
      maxLength={GROUP_NAME}
      autoComplete="off"
      autoCapitalize="words"
      enterKeyHint="next"
      value={draft ?? shown}
      onFocus={() => setDraft(shown)}
      onBlur={() => setDraft(null)}
      onChange={(e) => {
        setDraft(e.target.value);
        onChange(e.target.value);
      }}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        const all = [...document.querySelectorAll<HTMLInputElement>('.group-name')];
        const next = all[all.indexOf(e.currentTarget) + 1];
        if (next) next.focus();
        else e.currentTarget.blur();
      }}
    />
  );
}

/** The players by team, or in one list. */
function Roster({
  group,
  onChange,
  usual = (i) => usualName(group.players[i].id),
  remove,
  add,
  drop,
}: {
  group: Group;
  onChange: (g: Group) => void;
  usual?: (i: number) => string;
  remove?: (i: number) => void;
  add?: () => void;
  /** Lets teams play on without names. */
  drop?: () => void;
}) {
  const { players, teams, split } = group;
  const arrange = (next: number[]) => onChange({ ...group, split: next });
  const row = (i: number) => {
    const p = players[i];
    const name = p.name.trim() || usual(i);
    return (
      <Seat
        key={p.id}
        // Neutral, so that only teams carry color.
        face={
          <Disc>{p.name.trim() && p.name !== usual(i) ? [...name][0].toUpperCase() : i + 1}</Disc>
        }
        name={
          <NameField
            player={p}
            usual={usual(i)}
            onChange={(v) =>
              onChange({
                ...group,
                players: players.map((x, k) => (k === i ? { ...x, name: v } : x)),
              })
            }
          />
        }
      >
        {teams.length > 0 && (
          <MoveButton
            name={name}
            names={teams}
            from={split[i]}
            onMove={(to) => arrange(moveToTeam(split, i, to))}
          />
        )}
        {remove && <RemoveButton label={`Remove ${name}`} onClick={() => remove(i)} />}
      </Seat>
    );
  };
  const more = add && (
    <OpenSeat key="more">
      <Button small onClick={add}>
        Add player
      </Button>
    </OpenSeat>
  );
  if (!teams.length)
    return (
      <div className="group-roster" data-replay="block">
        <SeatSection title="Names">
          <SeatGroup framed label="Names">
            {players.map((_, i) => row(i))}
            {more}
          </SeatGroup>
        </SeatSection>
      </div>
    );
  const sizes = teamSizes(split, teams.length);
  const joins = smallestTeam(sizes);
  return (
    <div className="group-roster" data-replay="block">
      <TeamSection
        names={teams}
        framed
        also={drop && <TextButton onClick={drop}>Remove names</TextButton>}
        shuffle={() => arrange(shuffleTeams(split, (n) => Math.floor(Math.random() * n)))}
        action={(t) => <small>{playerCount(sizes[t])}</small>}
        seats={(t) => [...teamSeats(t, players.length, split).map(row), t === joins && more]}
      />
    </div>
  );
}

/** Scoring, teams, and players before a match. Every change leaves a valid group. */
export function GroupForm({
  limits: l,
  value: g,
  onChange,
  children,
}: {
  limits: GroupLimits;
  value: Group;
  onChange: (g: Group) => void;
  /** Rows that stand between the choices and the list of players. */
  children?: ReactNode;
}) {
  const [naming, setNaming] = useState(() => g.players.some(given));
  // Names outlast a smaller group or a turn at playing together.
  const known = useRef<string[]>([]);
  g.players.forEach((p, i) => {
    known.current[i] = given(p);
  });
  const last = useRef(g.players.length || l.start);
  if (g.players.length) last.current = g.players.length;
  // Teams list their players only once asked to.
  const listed = useRef(g.teams.length > 0 && g.players.length > 0);

  const choose = (scoring: Scoring, n = last.current, teams = g.teams.length || l.teams?.min) => {
    const t = scoring === 'teams' ? teams! : 0;
    if (t && !listed.current) {
      onChange(resolveGroup(l, { scoring, teams: t, players: [] }));
      return;
    }
    const size = Math.min(l.max, Math.max(fewestIn(l, scoring, t || 2), n));
    const players = Array.from({ length: size }, (_, i) => known.current[i] ?? '');
    let split: number[] | undefined;
    if (t && t === g.teams.length) {
      split = g.split.slice(0, size);
      while (split.length < size) split.push(smallestTeam(teamSizes(split, t)));
      if (teamSizes(split, t).some((k) => k < TEAM_LEAST)) split = dealTeams(size, t);
    }
    onChange(resolveGroup(l, { scoring, players, ...(t ? { teams: t, split } : {}) }));
  };
  const list = (on: boolean) => {
    listed.current = on;
    choose(g.scoring);
  };
  const low = fewestIn(l, g.scoring, g.teams.length || 2);
  const t = l.teams;
  return (
    <>
      {l.scoring.length > 1 && (
        <SelectRow<Scoring>
          label="Scoring"
          value={g.scoring}
          options={l.scoring.map((s) => ({ value: s, label: SCORING_NAMES[s] }))}
          onChange={(s) => choose(s)}
        />
      )}
      {t && g.teams.length > 0 && t.names.length > t.min && (
        <SelectRow
          label="Teams"
          value={g.teams.length}
          options={range(t.min, t.names.length)}
          onChange={(n) => choose(g.scoring, g.players.length, n)}
        />
      )}
      {g.players.length > 0 && l.max > low && (
        <SelectRow
          label="Players"
          value={g.players.length}
          options={range(low, l.max)}
          onChange={(n) => choose(g.scoring, n)}
        />
      )}
      {children}
      {g.teams.length > 0 && !g.players.length && <More onClick={() => list(true)}>Add names</More>}
      {g.players.length > 0 &&
        (g.teams.length || naming ? (
          <Roster
            group={g}
            drop={() => list(false)}
            onChange={(next) =>
              onChange(
                resolveGroup(l, {
                  ...next,
                  players: next.players.map((p) => ({ name: given(p) })),
                }),
              )
            }
          />
        ) : (
          <More onClick={() => setNaming(true)}>Add names</More>
        ))}
    </>
  );
}

/** Whether anything about this group can change during a match. */
const regroups = (m: Manifest, g?: Group) =>
  !!g && !!m.group?.changes && (!isOpen(m.group, g.scoring) || !!m.group.anytime?.length);

const titleOf = (m: Manifest, g: Group) => (isOpen(m.group!, g.scoring) ? 'Settings' : 'Players');

interface Editing {
  manifest: Manifest;
  host: MatchHost;
  onChanged?: (o: Observation) => void;
  /** Draws the settings that may change. */
  form: (defs: Manifest['settings'], value: Settings, set: (s: Settings) => void) => ReactNode;
}

function RegroupDialog({
  manifest,
  host,
  onClose,
  onChanged,
  form,
}: Editing & { onClose: () => void }) {
  const l = manifest.group!;
  const seen = useObservation(host);
  const [start] = useState(seen);
  const [group, setGroup] = useState(start.group!);
  const [settings, setSettings] = useState<Settings>(start.settings);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const first = joinedAfter(start.group!);
  const open = isOpen(l, group.scoring);
  const n = group.players.length;
  const low = fewestIn(l, group.scoring, group.teams.length || 2);
  const defs = Object.fromEntries((l.anytime ?? []).map((id) => [id, manifest.settings[id]]));

  // Newcomers carry ids of their own here and get real ones from the rules.
  const choice = {
    players: group.players.map((p) => (p.id < first ? p : { name: p.name })),
    ...(group.teams.length ? { split: group.split } : {}),
  };
  const bare = group.teams.length > 0 && !n;
  let problem = '';
  try {
    resolveGroup(l, choice, start.group);
  } catch (e) {
    problem = (e as Error).message;
  }
  const changed =
    JSON.stringify(group) !== JSON.stringify(start.group) ||
    Object.keys(defs).some((id) => settings[id] !== start.settings[id]);

  const add = () =>
    setGroup({
      ...group,
      players: [...group.players, { id: joinedAfter(group, first), name: '' }],
      split: group.teams.length
        ? [...group.split, smallestTeam(teamSizes(group.split, group.teams.length))]
        : [],
    });
  const remove = (i: number) =>
    setGroup({
      ...group,
      players: group.players.filter((_, k) => k !== i),
      split: group.split.filter((_, k) => k !== i),
    });
  const save = async () => {
    setBusy(true);
    setError('');
    const out = await host
      .move(
        regroupMove({
          ...(open ? {} : { group: choice }),
          settings: Object.fromEntries(Object.keys(defs).map((id) => [id, settings[id]])),
        }),
      )
      .catch(() => ({ ok: false as const, reason: "That change didn't go through. Try again." }));
    setBusy(false);
    if (!out.ok) return setError(out.reason);
    onChanged?.(host.get());
    onClose();
  };

  return (
    <Dialog
      title={titleOf(manifest, group)}
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="primary"
            disabled={busy || !changed || !!problem || !!seen.hold}
            onClick={save}
          >
            Save
          </Button>
        </>
      }
    >
      <div className="group-edit">
        <Problem>{seen.hold || problem || error}</Problem>
        <div className="group-edit" inert={!!seen.hold}>
          {bare && (
            <More
              onClick={() => {
                // Names dropped a moment ago come back.
                setGroup(
                  start.group!.players.length
                    ? start.group!
                    : resolveGroup(l, { players: Math.max(low, l.start) }, group, first),
                );
              }}
            >
              Add names
            </More>
          )}
          {!open && !bare && (
            <Roster
              group={group}
              onChange={setGroup}
              drop={() => setGroup({ ...group, players: [], split: [] })}
              usual={(i) =>
                group.players[i].id < first ? usualName(group.players[i].id) : 'New player'
              }
              remove={n > low ? remove : undefined}
              add={n < l.max ? add : undefined}
            />
          )}
          <div className="options">{form(defs, settings, setSettings)}</div>
        </div>
      </div>
    </Dialog>
  );
}

/** Opens the group of a match under way. `plain` draws it for the foot of an embed. */
export function GroupButton({ plain, ...editing }: Editing & { plain?: boolean }) {
  const { manifest, host } = editing;
  const seen = useObservation(host);
  const [open, setOpen] = useState(false);
  if (seen.result || !regroups(manifest, seen.group)) return null;
  const label = titleOf(manifest, seen.group!);
  const icon = label === 'Players' ? 'people' : 'edit';
  return (
    <>
      {plain ? (
        <button type="button" aria-haspopup="dialog" onClick={() => setOpen(true)}>
          <Icon name={icon} size={14} />
          {label}
        </button>
      ) : (
        <BarButton icon={icon} label={label} aria-haspopup="dialog" onClick={() => setOpen(true)} />
      )}
      {/* Clear of the styles of whichever bar holds the button. */}
      {open &&
        createPortal(<RegroupDialog {...editing} onClose={() => setOpen(false)} />, document.body)}
    </>
  );
}
