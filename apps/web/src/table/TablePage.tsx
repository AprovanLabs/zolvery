import { type ReactNode, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import {
  chatPath,
  chatPreset,
  type GameDetail,
  type GoneReason,
  hasAccount,
  MATCHMAKING_FLAG,
  MATCHMAKING_LIMITS,
  matchmakingPath,
  needsPlan,
  offered,
  peopleNeeded,
  signInPath,
  type Table,
  type TableAction,
  type TableBots,
  tablePath,
  UNHURRIED_DAYS,
} from 'zolvery/platform';
import {
  hasTables,
  isVersus,
  type Manifest,
  ranks,
  SQUAD,
  seatsFit,
  tableMinimum,
} from 'zolvery/runtime';
import { useAction } from '../app/actions';
import { ApiFailure, api, explain, outsideApp, unreachable, useLoad, useSession } from '../app/api';
import type { GameSlot } from '../app/features';
import { names, plural } from '../app/format';
import { host as around } from '../app/host';
import { played, remember } from '../app/memory';
import { Slot, watchers } from '../app/registry';
import { navigate, type Params } from '../app/router';
import {
  Absent,
  Avatar,
  BarButton,
  Button,
  ButtonLink,
  Detail,
  Dialog,
  GameIcon,
  Icon,
  type IconName,
  Load,
  More,
  Outside,
  Page,
  Problem,
  Section,
  ShareButton,
  Stir,
  Strip,
  SwitchRow,
  TextButton,
} from '../app/ui';
import { type LiveHost, liveHost } from '../boards/live';
import { GuestJoin, joinsAsGuest } from '../guest';
import { About, BACK, GameLayout } from '../play/layout';
import { playPath, verdict } from '../play/model';
import { useIntro } from '../play/rules';
import { paced, SettingsForm, SpeedRow } from '../play/setup';
import { Stage } from '../play/stage';
import { LobbyPreferences, MatchPreferences, matchBeside } from './beside';
import { whoseTurn } from './chat';
import { type Connection, connect, type Link } from './connection';
import { canConnect, type Direct, type DirectHost, directHost, newPeerId } from './direct';
import { beforePlay, handoff } from './handoff';
import { decline, Invite, inChat, SendAhead, useInvited, useSentInvite } from './invites';
import {
  AGAIN,
  connects,
  DirectNote,
  HELD,
  MORE_GAMES,
  myTables,
  ONLINE,
  offer,
  PACED,
  PaceChoice,
  PaceDetail,
  planned,
  privy,
  rankedHint,
  SizeRow,
  seats,
  setDirect,
  Upgrade,
} from './parts';
import { heir, hostsTable, seatingOf, takesBots } from './seating';
import { BotOptions, PlayerList, Seating } from './seats';
import { DeliveryNote, SendRow, SendToChat, type Talk, useTalk } from './talk';
import { TeamSwitcher } from './teams';

interface Props {
  table: Table;
  game: GameDetail;
  me: string | null;
  busy: boolean;
  act: (action: TableAction, body?: object) => void;
  /** Runs something else that concerns this table, showing why it failed. */
  run: (work: () => Promise<unknown>) => void;
  refresh: () => void;
  direct: boolean;
  setDirect: (on: boolean) => void;
  /** True while a player who opted out earlier must agree to direct play again. */
  again: boolean;
  /** Present inside a chat that the page sends to. */
  talk: Talk | null;
}

/** Where another table of this game starts. */
function freshPath(game: GameDetail) {
  if (!around.talk) return playPath(game.slug, ONLINE);
  return chatPreset(game) ? chatPath(game.slug) : BACK.to;
}

const hostName = (t: Table) => t.players.find((p) => p.id === t.host)?.name ?? 'The host';

const inviter = (t: Table) => t.invitedBy ?? hostName(t);
// Display names are unique, so the name finds who invited among those seated.
const inviterId = (t: Table) =>
  t.invitedBy ? t.players.find((p) => p.name === t.invitedBy)?.id : t.host;

function Join({
  direct,
  setDirect,
  again,
  table,
  game,
  busy,
  act,
  label = 'Join table',
  compact,
}: Props & { label?: string; compact?: boolean }) {
  const { actor, signIn } = useSession();
  if (joinsAsGuest(actor, table))
    return (
      <GuestJoin
        path={`/tables/${encodeURIComponent(table.id)}/guest`}
        back={tablePath(table.id)}
        action={label}
        compact={compact}
        note={
          table.direct && (
            <DirectNote manifest={game.manifest} connects={direct} alone={!!table.device} />
          )
        }
      />
    );
  if (offered(actor, 'table.join', { ...game, casual: !!table.guests }))
    return again ? (
      <>
        <p className="hint">{AGAIN}</p>
        <Button
          kind="primary"
          disabled={busy}
          onClick={() => {
            setDirect(true);
            act('join');
          }}
        >
          Join and connect directly
        </Button>
      </>
    ) : (
      <Button kind="primary" disabled={busy} onClick={() => act('join')}>
        {label}
      </Button>
    );
  if (actor.hidden)
    return <span className="table-wait">Online tables are off while your account is hidden.</span>;
  if (hasAccount(actor) || !signIn) return null;
  return (
    <ButtonLink to={signInPath(tablePath(table.id))}>
      {actor.guest ? 'Create an account to join' : 'Sign in to join'}
    </ButtonLink>
  );
}

/** What the choice of where a casual game runs means for its players. */
function runsNote(m: Manifest, direct: boolean, locked: boolean) {
  if (direct)
    return m.hasView
      ? `${HELD} Turn this off to keep that private.`
      : "Turn this off to keep everyone's IP address private.";
  const kept = m.hasView
    ? "Zolvery runs the game, so no player's device holds anything hidden."
    : "Zolvery runs the game, so devices don't connect to each other.";
  return locked ? `${kept} This can only be changed before others join.` : kept;
}

const DIRECT: Record<Direct, string> = {
  direct: 'Connected directly now.',
  connecting: 'Connecting…',
  server: 'Going through Zolvery for now.',
  relayed: 'Going through Zolvery for now.',
  waiting: 'Waiting for another device.',
};

/** A line on how a table's game is run. */
const WireNote = ({ icon = 'shield', children }: { icon?: IconName; children: ReactNode }) => (
  <p className="hint table-wired">
    <Icon name={icon} size={14} />
    <span>{children}</span>
  </p>
);

const SEEN = 'Other players here can see your IP address.';
const HIDDEN = "You play through Zolvery, so other players don't see your IP address.";

/** The same choice while plans decide who may keep casual play on Zolvery. */
function PlannedWiring({
  table,
  game,
  me,
  act,
  direct,
  setDirect,
  status,
}: Props & { status?: Direct }) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  const m = game.manifest;
  if (!table.casual || table.pace) return null;
  const seated = table.players.some((p) => p.id === me);
  if (!seated)
    return table.status === 'waiting' && !table.direct ? (
      <WireNote>{runsNote(m, false, false)}</WireNote>
    ) : null;
  const hosts = hostsTable(actor, table);
  const live = isVersus(m);
  const edits = hosts && table.status !== 'playing' && !live;
  const may = privy(actor);
  const summary = !table.direct
    ? runsNote(m, false, false)
    : [direct && canConnect() ? SEEN : HIDDEN, m.hasView && HELD].filter(Boolean).join(' ');
  if (!may)
    return (
      <div className="table-settings table-link">
        <WireNote>{summary}</WireNote>
        {table.direct && needsPlan(actor, 'table.private') && (
          <Upgrade note={offer(hosts && !live, m.hasView)} />
        )}
      </div>
    );
  const own = table.direct && canConnect();
  if (!edits && !own) return null;
  const locked = !table.direct && m.hasView && table.players.length > 1;
  if (!open)
    return (
      <div className="table-settings table-link">
        <WireNote>{summary}</WireNote>
        <More onClick={() => setOpen(true)}>Connection settings</More>
      </div>
    );
  return (
    <div className="table-settings options table-link">
      {edits &&
        (locked ? (
          <p className="hint">{runsNote(m, false, true)}</p>
        ) : (
          <SwitchRow
            label="Private table"
            hint={
              table.direct
                ? m.hasView
                  ? "Turn this on to have Zolvery run the game and keep what's hidden and everyone's IP address private."
                  : "Turn this on to have Zolvery run the game and keep everyone's IP address private."
                : runsNote(m, false, false)
            }
            on={!table.direct}
            onChange={(on) => act('setup', { direct: !on })}
          />
        ))}
      {own && (
        <SwitchRow
          label="Hide my IP address"
          hint={[status && DIRECT[status], direct ? SEEN : HIDDEN].filter(Boolean).join(' ')}
          on={!direct}
          onChange={(on) => setDirect(!on)}
        />
      )}
    </div>
  );
}

/** How many more games Zolvery runs for this host today, once few are left. */
function Allowance({ table }: { table: Table }) {
  const q = table.allowance;
  if (!q || table.status === 'playing' || q.left > 5) return null;
  return (
    <div className="table-settings table-link">
      <WireNote icon="clock">
        {q.left
          ? `You can start ${plural(q.left, 'more game')} like this today.`
          : `You've started all ${q.most} of today's games that Zolvery runs. More are available tomorrow.`}
      </WireNote>
      {!q.left && <Upgrade note={MORE_GAMES} />}
    </div>
  );
}

/** Whether a casual game runs between players' devices. Folded away, with its effect always said. */
function Wiring(props: Props & { status?: Direct }) {
  const { actor } = useSession();
  const { table, me } = props;
  if (table.matched && table.device)
    return table.players.some((p) => p.id === me) ? (
      <div className="table-settings table-link">
        <WireNote>{HIDDEN}</WireNote>
      </div>
    ) : null;
  return planned(actor) ? (
    <>
      <PlannedWiring {...props} />
      <Allowance table={props.table} />
    </>
  ) : (
    <OpenWiring {...props} />
  );
}

function OpenWiring({
  table,
  game,
  me,
  act,
  direct,
  setDirect,
  status,
}: Props & { status?: Direct }) {
  const { actor } = useSession();
  const [open, setOpen] = useState(false);
  const m = game.manifest;
  const seated = table.players.some((p) => p.id === me);
  const edits = !isVersus(m) && table.status !== 'playing' && hostsTable(actor, table);
  if (!table.casual) return null;
  if (table.pace) return null;
  if (!table.direct && !edits)
    return table.status === 'waiting' ? <WireNote>{runsNote(m, false, false)}</WireNote> : null;
  if (!seated) return null;
  const locked = !table.direct && m.hasView && table.players.length > 1;
  const own = table.direct && canConnect();
  if (!edits && !own) return null;

  const summary = !table.direct
    ? runsNote(m, false, false)
    : [direct && canConnect() && 'Other players here can see your IP address.', m.hasView && HELD]
        .filter(Boolean)
        .join(' ') || "You play through Zolvery, so other players don't see your IP address.";
  if (!open)
    return (
      <div className="table-settings table-link">
        <WireNote>{summary}</WireNote>
        <More onClick={() => setOpen(true)}>Connection settings</More>
      </div>
    );
  return (
    <div className="table-settings options table-link">
      {edits &&
        (locked ? (
          <p className="hint">{runsNote(m, false, true)}</p>
        ) : (
          <SwitchRow
            label="Play between devices"
            hint={runsNote(m, table.direct, false)}
            on={table.direct}
            onChange={(on) => act('setup', { direct: on })}
          />
        ))}
      {own && (
        <SwitchRow
          label="Direct connection"
          hint={[
            status && DIRECT[status],
            direct
              ? 'Turn off to play through Zolvery and keep your IP address from other players.'
              : "You play through Zolvery, so other players don't see your IP address.",
            !direct &&
              m.hasView &&
              "Another player's device may still hold what's hidden in the game.",
          ]
            .filter(Boolean)
            .join(' ')}
          on={direct}
          onChange={setDirect}
        />
      )}
    </div>
  );
}

/** Pace, casual or ranked, and after a game the computer players that fill seats. */
function Setup({ table, game, me, act, talk }: Props) {
  const { actor } = useSession();
  const m = game.manifest;
  const edits = table.status !== 'playing' && hostsTable(actor, table);
  const ranked = ranks(m, 'online');
  const seated = table.players.some((p) => p.id === me);
  const pace = table.pace && <PaceDetail />;
  // A chat's preset settles all of this.
  if (talk) return null;
  // Before a game, facts under the headline say this.
  if (!edits)
    return table.status !== 'waiting' && !table.invitation?.open && pace ? (
      <div className="table-settings">{pace}</div>
    ) : null;
  // Before a game, computer players are managed from their seats.
  const offersBots = table.status === 'over' && takesBots(m, table) && seated;
  const guests = table.players.some((p) => p.guest);
  // Without a plan, casual play here would move to devices after others sat down.
  const stuck =
    planned(actor) &&
    !privy(actor) &&
    !table.casual &&
    !table.pace &&
    m.hasView &&
    table.players.length > 1;
  return (
    <div className="table-settings options">
      {isVersus(m) ? null : table.pace && (table.players.length > 1 || actor.guest || inChat()) ? (
        pace
      ) : (
        <PaceChoice
          on={!!table.pace}
          onChange={(on) =>
            act(
              'setup',
              !on
                ? { pace: 'live' }
                : table.status === 'waiting'
                  ? {
                      pace: 'unhurried',
                      players: Math.max(tableMinimum(m), table.players.length),
                    }
                  : { pace: 'unhurried' },
            )
          }
        />
      )}
      {table.invitation && (
        <SizeRow
          manifest={m}
          value={table.invitation.players}
          least={table.players.length > 1 ? table.players.length + 1 : 0}
          onChange={(players) => act('setup', { players })}
        />
      )}
      {ranked && !actor.guest && (
        <SwitchRow
          label="Ranked"
          hint={
            guests
              ? 'Everyone here needs an account to play ranked.'
              : stuck
                ? `${rankedHint(m, false)} This can only be changed before others join.`
                : rankedHint(m, table.casual)
          }
          disabled={guests || stuck}
          on={!table.casual}
          onChange={(on) => {
            remember('table.kind', on ? 'ranked' : 'casual');
            act('setup', { casual: !on });
          }}
        />
      )}
      {offersBots && (
        <BotOptions table={table} manifest={m} set={(bots) => act('setup', { bots })} />
      )}
    </div>
  );
}

function Settings({ table, game, act, talk }: Props) {
  const { actor } = useSession();
  // The choice of computer teammates sits with the teams.
  const defs = game.manifest.squad
    ? Object.fromEntries(Object.entries(game.manifest.settings).filter(([id]) => id !== SQUAD))
    : game.manifest.settings;
  const ids = Object.keys(defs);
  if (!ids.length) return null;
  const edits = !talk && table.status !== 'playing' && hostsTable(actor, table);
  const shown = (table.status === 'playing' && table.match?.observation.settings) || table.settings;
  return (
    <div className={edits ? 'table-settings options' : 'table-settings'}>
      {edits ? (
        <SettingsForm
          fold
          defs={defs}
          value={table.settings}
          onChange={(settings) => act('settings', { settings })}
        />
      ) : (
        ids.map((id) => {
          const d = defs[id];
          const v = shown[id] ?? d.default;
          return (
            <Detail key={id} label={d.label} hint={d.description}>
              {d.type === 'choice'
                ? (d.options.find((o) => o.value === v)?.label ?? String(v))
                : d.type === 'toggle'
                  ? v
                    ? 'On'
                    : 'Off'
                  : String(v)}
            </Detail>
          );
        })
      )}
    </div>
  );
}

/** What kind of table this is, for those who can't change it. */
function Facts({ table, game, talk }: Props) {
  const m = game.manifest;
  if (talk) return null;
  const facts: [IconName, string][] = [];
  if (table.pace) facts.push(['hourglass', PACED]);
  if (ranks(m, 'online')) facts.push(table.casual ? ['people', 'Casual'] : ['trophy', 'Ranked']);
  if (!facts.length) return null;
  return (
    <ul className="table-facts">
      {facts.map(([icon, text]) => (
        <li key={text}>
          <Icon name={icon} size={14} />
          {text}
        </li>
      ))}
    </ul>
  );
}

/** Asks before doing something at a table that can't be taken back. */
function Ask({
  title,
  keep,
  go,
  onGo,
  onClose,
  children,
}: {
  title: string;
  keep: string;
  go: string;
  onGo: () => void;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="table-note">{children}</p>
      <div className="actions table-confirm">
        <Button onClick={onClose}>{keep}</Button>
        <Button
          kind="primary"
          onClick={() => {
            onClose();
            onGo();
          }}
        >
          {go}
        </Button>
      </div>
    </Dialog>
  );
}

/** Gives up a seat. A host leaving others behind hears what becomes of the table first. */
function Leave({ table, me, busy, act }: Props) {
  const [asking, setAsking] = useState(false);
  const others = table.players.filter((p) => p.id !== me).map((p) => p.name);
  const next = heir(table, me);
  const label = others.length ? 'Leave table' : table.invitation ? 'Cancel invite' : 'Close table';
  const asks = table.host === me && !table.matched && others.length > 0;
  const stays = around.talk ? 'close this instead.' : 'use the back arrow instead.';
  return (
    <div className="table-exit">
      <Button kind="quiet" disabled={busy} onClick={() => (asks ? setAsking(true) : act('leave'))}>
        <Icon name={others.length ? 'leave' : 'close'} />
        {label}
      </Button>
      {asking && asks && (
        <Ask
          title="Leave this table?"
          keep="Stay"
          go="Leave table"
          onGo={() => act('leave')}
          onClose={() => setAsking(false)}
        >
          {next
            ? `${next.name} becomes the host. To keep your seat, ${stays}`
            : `The table closes for ${names(others)}, since guests can't host this game. To keep your seat, ${stays}`}
        </Ask>
      )}
    </div>
  );
}

function Waiting(props: Props & { error: string | null }) {
  const { table, game, me, busy, act, error, talk } = props;
  const { actor, signIn } = useSession();
  const { manifest } = game;
  const seated = table.players.some((p) => p.id === me);
  const host = hostsTable(actor, table);
  const { people, most, free, need, bots, lone, gathers, fixed } = seatingOf(manifest, table);
  const size = table.invitation?.players;
  const invited = !seated && free > 0;
  const guest = joinsAsGuest(actor, table);
  const sent = useSentInvite(table.id);
  const moved = !!table.invitation?.open && table.mover !== undefined;
  const icon = <GameIcon src={game.icon} name={manifest.name} size={56} />;
  const setBots = (next: TableBots | null) => act('setup', { bots: next });
  const list = manifest.teams ? (
    <TeamSwitcher
      table={table}
      manifest={manifest}
      me={me}
      changed={props.refresh}
      fixed={!!talk}
    />
  ) : (
    <Seating
      table={table}
      manifest={manifest}
      me={me}
      changed={props.refresh}
      busy={busy}
      set={setBots}
    />
  );
  const options = (
    <section className="table-part table-options">
      <h3 className="section-title">{host ? 'Settings' : 'Game settings'}</h3>
      <div>
        <Setup {...props} />
        <Settings {...props} />
        {seated && <Slot name="table.settings" props={{ table }} />}
      </div>
    </section>
  );
  const wiring = (
    <div className="table-wiring">
      <Wiring {...props} />
    </div>
  );

  if (!seated) {
    let title = `${inviter(table)} invited you`;
    let note = `Take a seat to play ${manifest.name}.`;
    if (size) {
      title = `${inviter(table)} invited you to play ${manifest.name}`;
      note = moved
        ? `${hostName(table)} made the first move. Accept to take your turn.`
        : free === 1
          ? 'The game starts as soon as you accept.'
          : `The game starts once ${most} players are in.`;
    }
    if (guest)
      note = size
        ? `${note} Just choose a name, no account needed.`
        : `Choose a name to play ${manifest.name}. No account needed.`;
    else if (!actor.id && signIn)
      note = `Sign in or create a free account to play ${manifest.name}. You'll come right back here.`;
    if (!invited) {
      title = 'This table is full';
      note = table.device ? 'Every seat is taken.' : 'You can watch once the game starts.';
    }
    const answer = invited ? (
      <div className="table-answer">
        <Problem>{error}</Problem>
        <div className="actions table-buttons">
          <Join {...props} label={size ? 'Accept invite' : 'Join table'} />
          {table.invitedBy && (
            <Button
              kind="quiet"
              disabled={busy}
              onClick={() =>
                props.run(async () => {
                  await decline(table.id);
                  navigate(BACK.to);
                })
              }
            >
              Decline
            </Button>
          )}
        </div>
        {table.direct && !guest && (
          <DirectNote
            manifest={manifest}
            connects={props.direct || props.again}
            alone={!!table.device}
          />
        )}
        {table.device && privy(actor) && canConnect() && (
          <div className="options">
            <SwitchRow
              label="Hide my IP address"
              hint={props.direct ? SEEN : HIDDEN}
              on={!props.direct}
              onChange={(on) => props.setDirect(!on)}
            />
          </div>
        )}
      </div>
    ) : (
      <div className="table-answer">
        <Problem>{error}</Problem>
        <div className="actions table-buttons">
          <ButtonLink to={freshPath(game)} kind="secondary">
            Open a new table
          </ButtonLink>
        </div>
      </div>
    );
    return (
      <div className="table-room table-lobby" data-invited>
        <header>
          {invited ? (
            <span className="table-pair">
              <Avatar name={inviter(table)} player={inviterId(table)} large />
              {icon}
            </span>
          ) : (
            icon
          )}
          {!invited && <span className="table-game">{manifest.name}</span>}
          <h2>{title}</h2>
          <p role="status">{note}</p>
          <Facts {...props} />
        </header>
        {/* A guest's form is long, so it comes before the seats. */}
        {guest && answer}
        {list}
        {!guest && answer}
        {!talk && options}
        {wiring}
      </div>
    );
  }

  let title: string;
  let note: string;
  let waits = gathers || !host;
  if (size) {
    title =
      free <= 0
        ? 'Ready to play'
        : people > 1
          ? `Waiting for ${free} more`
          : size > 2
            ? 'Invite your friends'
            : 'Invite a friend';
    const how = inChat()
      ? 'Send the invite below.'
      : size > 2
        ? 'Send one invite to a group chat.'
        : 'Send the invite in any chat.';
    waits = free > 0 && people > 1 && (gathers || !host);
    note =
      free <= 0
        ? host
          ? 'Everyone is in.'
          : `${hostName(table)} will start the game.`
        : host && !gathers && bots
          ? 'Start now with computer players, or wait for friends to accept.'
          : size > 2
            ? `${how} The game starts by itself once ${size} players are in.`
            : `${how} The game starts as soon as they accept.`;
  } else {
    title = gathers ? 'Waiting for players' : 'Ready to play';
    if (need > 0)
      note = table.pace
        ? fixed
          ? 'Send the link. You can leave now, and the game starts when everyone has joined.'
          : 'Send the link. You can come back and start once people have joined.'
        : fixed
          ? 'Send the link. The game starts when everyone is here.'
          : `Send the link to your friends. ${plural(need, 'more player')} needed to start.`;
    else
      note = host
        ? manifest.squad && bots
          ? 'Start now, or wait for friends to take over from computer players.'
          : bots
            ? 'Start now with computer players, or wait for friends to take their seats.'
            : 'Start now, or wait for more players.'
        : `${hostName(table)} will start the game.`;
    if (host && lone) note = 'Send the link to the people you want to play with.';
    else if (host && manifest.teams && free <= 0)
      note = 'Everyone is here. Pick teams, then start.';
  }

  const spent = table.allowance?.left === 0;
  const start = (label: string) => (
    <Button
      kind={gathers && need <= 0 ? 'secondary' : 'primary'}
      disabled={busy || need > 0 || spent}
      onClick={() => act('start')}
    >
      {label}
    </Button>
  );
  const withBots = manifest.squad ? 'Start game' : `Start with ${plural(bots, 'computer player')}`;
  let go: ReactNode = null;
  if (host && size) {
    if (free <= 0) go = start('Start game');
    else if (!fixed && need <= 0) go = bots ? start(withBots) : start(`Start now with ${people}`);
  } else if (host && (!fixed || (planned(actor) && need <= 0)))
    go = start(
      need > 0
        ? `Need ${need} more`
        : bots || manifest.squad
          ? withBots
          : `Start with ${people} players`,
    );

  const chat = talk && { talk, table, game, me };
  const gather = chat ? (
    <>
      {free > 0 && (
        <div className="table-send">
          <div className="table-send-row">
            <SendToChat {...chat} calm={!host} />
          </div>
          <DeliveryNote {...chat} />
        </div>
      )}
      {list}
    </>
  ) : free > 0 ? (
    <Invite
      table={table}
      game={game}
      primary={host ? gathers : !size}
      title={size && !game.private ? undefined : 'Invite friends'}
      between={list}
    />
  ) : (
    list
  );

  return (
    <div className="table-room table-lobby">
      <header>
        {icon}
        <div>
          <span className="table-game">{manifest.name}</span>
          <h2>
            {title}
            {waits && <Stir />}
          </h2>
          <p role="status">{note}</p>
          {!host && <Facts {...props} />}
        </div>
      </header>
      {gather}
      {!talk && <Slot name="table.offer" props={{ table, sent, late: false }} />}
      {!talk && options}
      {wiring}
      <LobbyPreferences
        table={table}
        me={me}
        slot={{
          game,
          host: null,
          mode: ONLINE,
          modes: [],
          setMode: (id) => navigate(playPath(game.slug, id)),
        }}
      />
      <Leave {...props} />
      {(go || error || (!talk && seated)) && (
        <div className="table-dock">
          {!talk && <Slot name="table.offer" props={{ table, sent, late: true }} />}
          <Problem>{error}</Problem>
          {go}
        </div>
      )}
    </div>
  );
}

/** What comes after a match: a rematch, a seat, or a new table. */
function Next(props: Props) {
  const { table, game, me, busy, act } = props;
  const finds = useSession().flags?.includes(MATCHMAKING_FLAG);
  const mine = table.players.find((p) => p.id === me);
  const min = peopleNeeded(game.manifest, table.bots, table.players.length, table.matched);
  const anew =
    table.matched && finds && mine && !around.talk
      ? matchmakingPath(game.slug, { pace: table.pace ?? 'live', ranked: !table.casual })
      : null;
  const fresh = anew ? (
    <ButtonLink to={anew}>Find new players</ButtonLink>
  ) : (
    <ButtonLink to={freshPath(game)} kind="secondary">
      Open a new table
    </ButtonLink>
  );
  if (!mine) {
    if (table.matched || table.players.length >= game.manifest.seats.max) return fresh;
    return <Join {...props} label="Join the next game" compact />;
  }
  if (table.players.length < min) return fresh;
  const ready = table.players.filter((p) => p.ready);
  const rest = table.players.filter((p) => !p.ready && p.id !== me).map((p) => p.name);
  if (!mine.ready)
    return (
      <>
        <Button kind="primary" disabled={busy} onClick={() => act('rematch', { ready: true })}>
          {game.manifest.coop ? 'Play again' : ready.length ? 'Accept rematch' : 'Rematch'}
        </Button>
        {anew && (
          <ButtonLink kind="quiet" to={anew}>
            Find new players
          </ButtonLink>
        )}
      </>
    );
  return (
    <>
      <span className="table-wait">Waiting for {names(rest)}</span>
      {ready.length >= peopleNeeded(game.manifest, table.bots, ready.length, table.matched) && (
        <Button kind="primary" disabled={busy} onClick={() => act('start')}>
          Start without {rest.length === 1 ? rest[0] : 'them'}
        </Button>
      )}
      <Button kind="quiet" disabled={busy} onClick={() => act('rematch', { ready: false })}>
        Cancel
      </Button>
    </>
  );
}

function afterword({ table, game, me }: Props): string | null {
  const mine = table.players.find((p) => p.id === me);
  const uncounted = table.reset ? "Leaderboards were reset, so this game didn't count." : null;
  if (!mine) return uncounted;
  const gone = table.left;
  if (
    table.players.length <
    peopleNeeded(game.manifest, table.bots, table.players.length, table.matched)
  )
    return gone.length
      ? `${names(gone)} left the table.`
      : "There aren't enough players for another game.";
  const keen = table.players.filter((p) => p.ready && p.id !== me).map((p) => p.name);
  if (mine.ready || !keen.length) return uncounted;
  const what = game.manifest.coop ? 'to play again' : 'a rematch';
  return `${names(keen)} ${keen.length === 1 ? 'wants' : 'want'} ${what}.`;
}

/** True once `at` has passed. */
function usePassed(at: number | undefined) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (at === undefined) return;
    const wait = at - Date.now();
    if (wait <= 0) return setNow(Date.now());
    const t = setTimeout(() => setNow(Date.now()), wait + 250);
    return () => clearTimeout(t);
  }, [at]);
  return at !== undefined && now >= at;
}

/** True once `on` has held for a moment, so brief blips stay quiet. */
function useSettled(on: boolean, ms = 1500) {
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!on) return setSettled(false);
    const t = setTimeout(() => setSettled(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return on && settled;
}

function Banner({
  props,
  link,
  resume,
  status,
}: {
  props: Props;
  link: Link;
  resume: () => void;
  status?: Direct;
}) {
  const { table, game, me, busy, act } = props;
  const claimable = usePassed(table.claim?.at);
  const button = (label: string, onClick: () => void) => (
    <TextButton disabled={busy} onClick={onClick}>
      {label}
    </TextButton>
  );
  const seated = table.players.some((p) => p.id === me);
  const away = table.players.filter((p) => !p.here && p.id !== me).map((p) => p.name);
  const lost = useSettled(link === 'lost', 1000);
  const missing = useSettled(away.length > 0);
  const stalled = useSettled(status === 'waiting' && !props.again, 2500);
  const matchedLive = !!table.matched && !!table.device;
  const held = useSettled(matchedLive && !!table.claim);
  let strip = null;
  if (lost)
    strip = (
      <Strip end={button('Try now', resume)}>
        {seated ? 'Reconnecting… Your seat is saved.' : 'Reconnecting…'}
      </Strip>
    );
  else if (link === 'elsewhere')
    strip = <Strip end={button('Play here', resume)}>You have too many tables open.</Strip>;
  else if (table.status === 'playing' && table.match && !table.invitation?.open) {
    const { observation: o, id } = table.match;
    const slow = table.players.find((p) => p.id === table.claim?.player);
    if (o.me === null)
      strip = table.match.device ? null : <Strip end="Watching">This game is in progress</Strip>;
    else if (claimable && slow) {
      const past = table.claim?.carryOn;
      const held = past ? o.turn.map((s) => o.seats[s]).filter((s) => !s.bot) : [];
      const label = past
        ? 'Carry on'
        : matchedLive ||
            (o.seats.length === 2 && !game.manifest.coop) ||
            game.manifest.teams?.length === 2
          ? 'Claim win'
          : 'End game';
      strip = (
        <Strip end={button(label, () => act('claim', { match: id }))}>
          {held.length > 1
            ? `${names(held.map((s) => s.name))} are taking a while`
            : `${slow.name} ${
                matchedLive
                  ? 'is away'
                  : table.matched && table.mover === undefined
                    ? "hasn't made a first move"
                    : table.pace
                      ? `hasn't moved in ${UNHURRIED_DAYS} days`
                      : slow.here
                        ? 'has been thinking a while'
                        : 'is away'
              }`}
        </Strip>
      );
    } else if (table.reset) {
      const m = game.manifest;
      const n = table.players.length;
      const again = hasTables(m) && ranks(m, 'online') && n >= tableMinimum(m) && seatsFit(m, n);
      const ready = table.players.some((p) => p.id === me && p.ready);
      const others = table.players.filter((p) => p.id !== me);
      const keen = others.filter((p) => p.ready).map((p) => p.name);
      if (!again)
        strip = <Strip end="Unranked">Leaderboards were reset, so this game won't count.</Strip>;
      else if (ready)
        strip = (
          <Strip end={button('Cancel', () => act('rematch', { ready: false }))}>
            Waiting for {names(others.filter((p) => !p.ready).map((p) => p.name))} to start a ranked
            game.
          </Strip>
        );
      else if (keen.length)
        strip = (
          <Strip end={button('Accept', () => act('rematch', { ready: true }))}>
            {names(keen)} {keen.length === 1 ? 'wants' : 'want'} to start over with a ranked game.
          </Strip>
        );
      else
        strip = (
          <Strip end={button('New ranked game', () => act('rematch', { ready: true }))}>
            Leaderboards were reset, so this game won't count.
          </Strip>
        );
    } else if (matchedLive && table.claim && slow) {
      if (missing || held) strip = <Strip end="Their seat is saved">{slow.name} is away</Strip>;
    } else if (matchedLive && (stalled || missing))
      strip = away.length ? (
        <Strip end={`Up to ${MATCHMAKING_LIMITS.realtime.arriveMs / 1000} seconds`}>
          Waiting for {names(away)} to arrive
        </Strip>
      ) : (
        <Strip end="">Connecting…</Strip>
      );
    else if (stalled)
      strip = (
        <Strip end="Up to 3 minutes">
          Waiting for a player's device to carry on. Without one the game ends.
        </Strip>
      );
    else if (missing && !table.pace)
      strip = (
        <Strip end={away.length === 1 ? 'Their seat is saved' : 'Their seats are saved'}>
          {names(away)} {away.length === 1 ? 'is' : 'are'} away
        </Strip>
      );
  }
  return (
    <div className="play-top" data-direct={status}>
      <div className="play-banner">{strip}</div>
    </div>
  );
}

const quiet = () => () => {};

function Room({
  table: live,
  game,
  link,
  conn,
  direct,
  choose,
}: {
  table: Table;
  game: GameDetail;
  link: Link;
  conn: Connection;
  direct: boolean;
  choose: (on: boolean) => void;
}) {
  const table = useInvited(live);
  const { actor, signIn, flags } = useSession();
  const finds = flags?.includes(MATCHMAKING_FLAG);
  const me = actor.id;
  const { busy, error, run } = useAction();
  const [quitting, setQuitting] = useState<false | 'cancel' | 'forfeit'>(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { match } = table;
  const talk = useTalk(live, game, me);

  const casual = table.direct && !match?.ranked;
  const alone = !!match?.device;
  const host = useMemo<LiveHost | DirectHost | null>(() => {
    if (!match) return null;
    const fail = (e: Error) => setFailed(explain(e));
    return (alone || (casual && conn.peer)) && me && match.observation.me !== null
      ? directHost(match, conn, me, fail)
      : liveHost(match, fail, undefined, false, talk?.watch);
  }, [match?.id, match?.observation.me, attempt, conn, alone || (casual && !!conn.peer), talk]);
  const wire = host && 'start' in host ? host : null;
  useEffect(() => wire?.start(), [wire]);
  const ready = useSyncExternalStore(wire?.watch ?? quiet, wire?.ready ?? (() => true));
  const status = useSyncExternalStore<Direct>(
    wire?.watch ?? quiet,
    wire?.direct ?? (() => 'server'),
  );
  const seen = useMemo(
    () => (host ? watchers.flatMap((w) => w(game, ONLINE) ?? []) : []),
    [host, game],
  );
  useEffect(() => {
    if (!host) return;
    const offs = seen.map((w) => w.open?.(host));
    return () => {
      for (const off of offs) off?.();
    };
  }, [host, seen]);
  useEffect(() => {
    if (match) host?.update(match);
  }, [host, match]);
  useEffect(() => {
    setFailed(null);
    setQuitting(false);
  }, [match?.id]);

  const seated = table.players.some((p) => p.id === me);
  const sent = useSentInvite(table.id);
  const mayJoin =
    joinsAsGuest(actor, table) ||
    offered(actor, 'table.join', { ...game, casual: !!table.guests }) ||
    (!actor.hidden && !hasAccount(actor) && !!signIn);
  // Read before this table counts as played.
  const intro = useIntro(game, {
    ready: beforePlay(table, game, me, mayJoin),
    begun: seated && !!match && table.mover !== undefined,
    action: 'Got it',
  });
  useEffect(() => {
    if (seated) played(game.slug);
  }, [seated]);

  const act: Props['act'] = (action, body) =>
    void run(async () => {
      const go = () => conn.act(action, body);
      await (talk ? talk.act(action, go, () => conn.get().table) : go());
      if (action === 'leave') {
        const { who, list } = myTables.get();
        myTables.publish(
          who,
          list.filter((t) => t.id !== table.id),
        );
        navigate(table.matched && finds && !talk ? matchmakingPath() : playPath(game.slug, ONLINE));
      }
    });
  const again = !!table.device && !table.matched && planned(actor) && !privy(actor) && !direct;
  const props: Props = {
    talk,
    again,
    table,
    game,
    me,
    busy,
    act,
    run: (work) => void run(work),
    refresh: conn.refresh,
    direct,
    setDirect: choose,
  };
  const slot: GameSlot = {
    game,
    host,
    mode: ONLINE,
    modes: [{ id: ONLINE, label: 'Multiplayer', ranks: 'online' }],
    setMode: (id) => navigate(playPath(game.slug, id)),
  };
  const playing = table.status === 'playing' && !!match && match.observation.me !== null;
  const ahead = !!table.invitation?.open;
  // Whoever is invited to a game begun ahead of them answers first.
  const lobby = table.status === 'waiting' || (ahead && !seated);
  const unseen = alone && (!wire || (!ready && table.status === 'over'));
  const beside =
    lobby || failed || unseen || (again && playing) ? null : matchBeside(table, me, slot, ready);
  const boards = game.manifest.boards.length > 0;
  const note = table.status === 'over' ? afterword(props) : null;
  // Whether forfeiting hands the other player a win.
  const two =
    (match?.observation.seats.length === 2 || (!!table.matched && !!table.device)) &&
    !game.manifest.coop;
  const pass = inChat() ? null : handoff(table, game, me, location.origin);
  const sharing = pass && (
    <ShareButton of={pass.shared} kind="quiet">
      {pass.label}
    </ShareButton>
  );
  const ended = pass?.over ? sharing : null;
  // At live tables, wait out a moment's absence.
  const settled = useSettled(!!ended);
  const chat = talk && { talk, table: live, game, me };
  const passing = chat ? <SendToChat {...chat} calm /> : table.pace || settled ? ended : null;
  const players = game.manifest.teams ? (
    <TeamSwitcher
      table={table}
      manifest={game.manifest}
      me={me}
      changed={conn.refresh}
      fixed={!!talk}
    />
  ) : (
    <PlayerList table={table} me={me} changed={conn.refresh} />
  );
  const leave = table.status === 'over' && seated && (
    <Button className="table-leave" disabled={busy} onClick={() => act('leave')}>
      <Icon name="leave" />
      Leave table
    </Button>
  );

  return (
    <GameLayout
      game={game}
      version={!lobby ? match?.version : undefined}
      scores={boards && !lobby && !talk}
      intro={intro}
      setup={lobby}
      primary={beside && <Slot name="match.bar" props={beside} />}
      quit={
        playing && (
          <BarButton
            icon={ahead ? 'close' : 'flag'}
            label={ahead ? 'Cancel invite' : 'Forfeit'}
            aria-haspopup="dialog"
            onClick={() => setQuitting(ahead ? 'cancel' : 'forfeit')}
          />
        )
      }
      details={
        talk ? (
          <Section title="Players">
            {players}
            <Settings {...props} />
            {leave}
            <Problem>{error}</Problem>
          </Section>
        ) : (
          <>
            {!lobby && (
              <Section
                title="This table"
                aside={
                  table.ranked
                    ? 'Ranked'
                    : table.reset
                      ? 'Unranked'
                      : table.casual && ranks(game.manifest, 'online')
                        ? 'Casual'
                        : seats(game.manifest)
                }
              >
                {players}
                {ahead && <Invite table={table} game={game} primary={false} people />}
                <Setup {...props} />
                <Settings {...props} />
                {playing && paced(game.manifest) && match.observation.seats.some((s) => s.bot) && (
                  <div className="table-settings options">
                    <SpeedRow />
                  </div>
                )}
                <Wiring {...props} status={playing && direct ? status : undefined} />
                {seated && (
                  <div className="table-settings">
                    <Slot name="table.settings" props={{ table }} />
                  </div>
                )}
                {pass && !pass.over && <div className="table-share">{sharing}</div>}
                {table.status === 'over' && seated && (
                  <>
                    {!table.matched && table.players.length < game.manifest.seats.max && (
                      <Invite table={table} game={game} primary={false} />
                    )}
                    {leave}
                  </>
                )}
                <Problem>{error}</Problem>
              </Section>
            )}
            {beside && <MatchPreferences match={beside} />}
            {boards && (
              <Slot key={`${game.version}:${table.reset}`} name="game.boards" props={slot} />
            )}
            <About game={game} actions={game.private && <Slot name="game.actions" props={slot} />}>
              <Slot name="game.about" props={slot} />
            </About>
          </>
        )
      }
    >
      <Banner
        props={props}
        link={link}
        resume={conn.resume}
        status={playing ? status : undefined}
      />
      {lobby ? (
        <Waiting {...props} error={error} />
      ) : again && playing ? (
        <div className="table-room">
          <header>
            <h2>Play between devices?</h2>
            <p role="status">{[AGAIN, game.manifest.hasView && HELD].filter(Boolean).join(' ')}</p>
          </header>
          <Upgrade note={offer(table.host === me, game.manifest.hasView)} />
          <div className="actions table-buttons">
            <Button kind="primary" onClick={() => choose(true)}>
              Connect directly
            </Button>
            <Button kind="quiet" onClick={() => setQuitting('forfeit')}>
              Forfeit
            </Button>
          </div>
        </div>
      ) : host && match && unseen ? (
        <div className="table-room">
          <header>
            <h2>
              {table.status === 'over'
                ? verdict(host.get(), game.manifest.teams)
                : 'This game is in progress'}
            </h2>
            <p role="status">
              {note ??
                (table.status === 'over'
                  ? 'This game was played between devices.'
                  : 'Games played between devices can only be seen by their players.')}
            </p>
          </header>
          <Problem>{error}</Problem>
          {table.status === 'over' && (
            <div className="actions table-buttons">
              <Next {...props} />
              {passing}
            </div>
          )}
        </div>
      ) : host && match ? (
        <>
          <Stage
            src={match.frame}
            title={game.manifest.name}
            teams={game.manifest.teams}
            host={ready ? host : null}
            failed={failed}
            onFail={(reason) => {
              for (const w of seen) w.fail?.('view', new Error(reason), host);
              setFailed('Something went wrong showing this game.');
            }}
            onRetry={() => {
              setFailed(null);
              setAttempt((n) => n + 1);
            }}
            retryLabel="Try again"
            action={<Next {...props} />}
            below={
              chat ? (
                seated && <SendRow {...chat} />
              ) : (
                <>
                  {ahead && <SendAhead table={table} game={game} />}
                  {playing && seated && <Slot name="table.below" props={{ table, sent }} />}
                </>
              )
            }
            whose={chat && seated ? whoseTurn(chat.talk.latest(live)) : null}
            hold={chat ? seated : ahead && !inChat()}
            extra={
              <div className="table-after">
                {note && <p>{note}</p>}
                {passing}
                {chat && <DeliveryNote {...chat} />}
                <Problem>{error}</Problem>
                {seated && !chat && <Slot name="table.offer" props={{ table, sent }} />}
                {seated && <Slot name="game.result" props={{ ...slot, host }} />}
              </div>
            }
          />
          {beside && <Slot name="match.dock" props={beside} />}
          {table.status === 'playing' && <Problem>{error}</Problem>}
        </>
      ) : (
        <div className="table-room">
          <header>
            <h2>This game ended early</h2>
            <p role="status">
              {table.disputed
                ? "Players' devices disagreed about this game, so it stopped with no result."
                : (note ??
                  (table.matched && table.device
                    ? "Someone didn't arrive in time, or the game stopped before anyone finished."
                    : table.device
                      ? 'It stopped before anyone finished, or no device was left to run it.'
                      : 'It was closed before anyone finished.'))}
            </p>
          </header>
          <Problem>{error}</Problem>
          <div className="actions table-buttons">
            <Next {...props} />
          </div>
        </div>
      )}
      {quitting === 'cancel' && playing && ahead && (
        <Ask
          title="Cancel this invite?"
          keep="Keep it"
          go="Cancel invite"
          onGo={() => act('leave')}
          onClose={() => setQuitting(false)}
        >
          The link stops working and this game is discarded.
        </Ask>
      )}
      {quitting === 'forfeit' && playing && !ahead && (
        <Ask
          title="Forfeit this game?"
          keep="Keep playing"
          go="Forfeit"
          onGo={() => act('forfeit', { match: match.id })}
          onClose={() => setQuitting(false)}
        >
          {two && !(table.matched && table.device && game.manifest.teams)
            ? `${(table.matched && table.device ? table.players.find((p) => p.id !== me) : match.observation.seats.find((s) => !s.local))?.name} wins and the game ends now.`
            : game.manifest.teams?.length === 2
              ? 'The other team wins and the game ends now for everyone.'
              : 'The game ends now for everyone at the table.'}
        </Ask>
      )}
    </GameLayout>
  );
}

/** An empty table. */
const EmptyTable = () => (
  <svg className="table-art" width="136" height="72" viewBox="0 0 136 72" aria-hidden="true">
    <rect x="42" y="14" width="52" height="44" rx="14" />
    <circle cx="20" cy="36" r="12" />
    <circle cx="116" cy="36" r="12" />
  </svg>
);

const Gone = ({
  reason,
  title,
  children,
}: {
  reason: GoneReason;
  title: string;
  children: string;
}) => (
  <Absent reason={reason} title={title} art={<EmptyTable />}>
    {children}
  </Absent>
);

const Removed = () => (
  <Gone reason="removed" title="This game was removed">
    Its maker took it down, so this table has closed.
  </Gone>
);

/** The outline of a table while it loads. */
const Arriving = () => (
  <div className="table-arriving" role="status" aria-busy="true" aria-label="Loading">
    <div>
      <i />
      <span>
        <i />
        <i />
      </span>
    </div>
    <i />
    <i />
    <span>
      <Stir />
      Finding your table…
    </span>
  </div>
);

interface Wired {
  /** Asks to take part in matches devices run even with direct connections off. */
  need: (on: boolean | 'relay') => void;
  conn: Connection;
  direct: boolean;
  choose: (on: boolean) => void;
}

function WithGame(props: Wired & { table: Table; link: Link }) {
  const { game: slug, version } = props.table;
  const path = `/games/${encodeURIComponent(slug)}`;
  const game = useLoad(`${path}@${version}`, () => api<GameDetail>(path), { keep: true });
  const { need } = props;
  const live = game.status === 'ready' && isVersus(game.data.manifest);
  const relayed = !!props.table.matched && !!props.table.device;
  useEffect(() => need(relayed ? 'relay' : live), [need, live, relayed]);
  if (game.status === 'error' && game.error instanceof ApiFailure && game.error.status === 404)
    return <Page back={BACK}>{outsideApp(game.error) ? <Outside /> : <Removed />}</Page>;
  if (game.status !== 'ready')
    return (
      <Page back={BACK}>
        <Load of={game} loading={<Arriving />}>
          {() => null}
        </Load>
      </Page>
    );
  return <Room {...props} game={game.data} />;
}

function Connected(wired: Wired) {
  const { conn } = wired;
  const { table, link, error } = useSyncExternalStore(conn.subscribe, conn.get);
  const cut = !table && unreachable(error) ? error!.message : null;
  useEffect(() => {
    if (cut) void around.unavailable?.('offline', cut);
  }, [cut]);
  if (table) return <WithGame table={table} link={link} {...wired} />;
  return (
    <Page back={BACK}>
      {error?.status === 410 ? (
        <Removed />
      ) : error?.status === 403 ? (
        <Gone reason="barred" title="You can't be at this table">
          {error.message}
        </Gone>
      ) : error?.status === 404 ? (
        <Gone reason="closed" title="This table has closed">
          Tables close when everyone leaves. Ask for a new link, or open your own.
        </Gone>
      ) : (
        <Load
          of={
            error
              ? { status: 'error', error, retry: conn.resume }
              : { status: 'loading', retry: conn.resume }
          }
          loading={<Arriving />}
        >
          {() => null}
        </Load>
      )}
    </Page>
  );
}

export function TablePage({ params }: { params: Params }) {
  const { actor } = useSession();
  const [conn, setConn] = useState<Connection | null>(null);
  // The choice belongs to the standing it was made in, since a plan may change meanwhile.
  const standing = planned(actor) ? (privy(actor) ? 'paid' : 'free') : '';
  const [choice, choose] = useState(() => ({ standing, on: connects(actor) }));
  const direct = choice.standing === standing ? choice.on : connects(actor);
  const able = !!actor.id && !actor.terms;
  // Under plans every device takes part, through Zolvery when it can't or won't connect directly.
  const shield = planned(actor) && privy(actor) && !direct;
  // Real-time tables run between devices even without plans.
  const [always, setAlways] = useState<boolean | 'relay'>(false);
  const peer =
    always === 'relay'
      ? able
      : planned(actor)
        ? able && (direct || shield)
        : always
          ? able
          : direct && able && canConnect();
  const via =
    always === 'relay'
      ? 'relay'
      : shield
        ? 'shield'
        : planned(actor)
          ? canConnect()
            ? undefined
            : 'relay'
          : always && !(direct && canConnect())
            ? 'relay'
            : undefined;
  useEffect(() => {
    const c = connect(params.id, peer ? newPeerId() : undefined, via);
    setConn(c);
    return () => {
      c.close();
      setConn(null);
    };
  }, [params.id, actor.id]);
  useEffect(() => conn?.setPeer(peer ? newPeerId() : undefined, via), [conn, peer, via]);
  return conn ? (
    <Connected
      conn={conn}
      direct={direct}
      need={setAlways}
      choose={(on) => {
        setDirect(on);
        choose({ standing, on });
      }}
    />
  ) : (
    <Page back={BACK}>
      <Arriving />
    </Page>
  );
}
