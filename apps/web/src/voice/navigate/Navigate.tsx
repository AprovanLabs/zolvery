// Voice navigation: its switch in settings and the pill that follows the
// player from page to page.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { browsePath } from 'zolvery/browse';
import {
  APP_PAGES,
  can,
  FRIENDS_FLAG,
  FRIENDS_PAGE,
  MATCHMAKING_FLAG,
  MATCHMAKING_PATH,
  profilePath,
  type Session,
  type VoiceReader,
} from 'zolvery/platform';
import { useSession } from '../../app/api';
import { useGate } from '../../app/entitlements';
import { host } from '../../app/host';
import { still } from '../../app/motion';
import { nav, Slot } from '../../app/registry';
import { admits } from '../../app/shell';
import { modalNow, SwitchRow, useModal } from '../../app/ui';
import { useGames } from '../../home';
import { Consent, Docked, decider, none, Settings, useRecognizer, usual, WAITING } from '../common';
import type { Control } from '../control';
import { Marks, type Over } from '../Highlights';
import { useRoom } from '../room';
import { useVoice, voiceState } from '../state';
import { catalogOf } from './catalog';
import { borrow, carries, carry, holding, share, sharedMic, useShared } from './handoff';
import { keepNavigating, useNavigating } from './kept';
import { createNavigator, elementOf, outsideOf } from './navigator';
import { type Around, layerNow } from './page';
import type { Place } from './read';
import './navigate.css';

/** Voice navigation on this device. It is on once the player agreed here to the reader in use. */
function useNavigation() {
  const me = useSession().actor.id!;
  const v = useVoice();
  const kept = useNavigating();
  const { reader } = v;
  return {
    ready: v.ready,
    reader,
    prefs: v.prefs,
    on: !!reader && kept?.account === me && kept.reader === reader,
    agree: () => reader && keepNavigating({ account: me, reader }),
    off: () => keepNavigating(null),
  };
}

/** The switch among the choices on the account page. */
export function Setting() {
  const n = useNavigation();
  const [asking, setAsking] = useState(false);
  const gate = useGate('voice.navigate');
  if (!n.ready) return null;
  if (gate.locked)
    return (
      <div className="options voice-setting" data-replay="block">
        <SwitchRow
          label="Voice navigation"
          hint="Move around Zolvery by speaking"
          on={false}
          onChange={gate.ask}
        />
        {gate.offer && <Slot name="upgrade" props={gate.offer} />}
      </div>
    );
  return (
    <div className="options voice-setting" data-replay="block">
      <SwitchRow
        label="Voice navigation"
        hint="Move around Zolvery by speaking"
        on={n.on}
        onChange={(on) => (on ? setAsking(true) : n.off())}
      />
      {n.on && <Settings what="command" />}
      {asking && (
        <Consent
          title="Navigate by voice"
          reader={n.reader}
          sends="Most commands stay on your device. For others, the text of the command and the names of buttons and games on the page go to"
          onAgree={n.agree}
          onClose={() => setAsking(false)}
        >
          <p>
            Say the name of a button, link, or game to use it. The microphone stays on as you move
            between pages on this device. Playing a game by voice has its own switch on each game.
          </p>
          <ul>
            <li>“Search for chess”, “open settings”, and “go back” work anywhere.</li>
            <li>“Show numbers” labels everything you can choose.</li>
            <li>“Cancel” stops a command and “stop listening” pauses the microphone.</li>
            <li>Press and hold the bar at the bottom to turn it off.</li>
          </ul>
        </Consent>
      )}
    </div>
  );
}

function placesFor({ actor, flags }: Session): Place[] {
  const list: Place[] = [
    {
      name: 'Home',
      to: '/',
      also: [
        'home page',
        'homepage',
        'main page',
        'main menu',
        'start page',
        'games',
        'go home',
        'take me home',
        'back home',
        'go back home',
      ],
    },
    {
      name: 'Settings',
      to: APP_PAGES.account,
      also: ['account', 'my account', 'account settings', 'app settings'],
    },
    { name: 'Profile', to: profilePath(actor.id!), also: ['public profile'] },
    {
      name: 'Favorites',
      to: browsePath({ favorites: true }),
      also: ['favourites', 'favorite games'],
    },
    {
      name: 'Your games',
      to: APP_PAGES.turns,
      also: ['my matches', 'matches', 'tables', 'my tables', 'invitations', 'invites', 'my turns'],
    },
  ];
  if (flags?.includes(FRIENDS_FLAG) && can(actor, 'account.friends'))
    list.push({ name: 'Friends', to: FRIENDS_PAGE, also: ['friends list', 'friend list'] });
  if (flags?.includes(MATCHMAKING_FLAG))
    list.push({
      name: 'Find players',
      to: MATCHMAKING_PATH,
      also: ['matchmaking', 'find opponents'],
    });
  for (const n of nav)
    if (n.to !== '/' && admits(n.webOnly, actor) && (!n.show || n.show(actor)))
      list.push({ name: n.label, to: n.to });
  list.push(
    {
      name: 'Support',
      to: APP_PAGES.support,
      also: ['help center', 'contact support', 'contact us'],
    },
    { name: 'Privacy', to: APP_PAGES.privacy, also: ['privacy policy'] },
    { name: 'Terms', to: APP_PAGES.terms, also: ['terms of use', 'terms of service'] },
  );
  return list;
}

const over: Over = {
  owns: (list) => list.some((c) => c.touch?.m.own),
  at: elementOf,
  home: () => modalNow() ?? document.body,
  reveal(el) {
    const r = el.getBoundingClientRect();
    const box = el.closest('.dialog-body, .pick-list')?.getBoundingClientRect();
    const top = box?.top ?? 0;
    const bottom = box?.bottom ?? innerHeight - room();
    if (r.top < top || r.bottom > bottom || r.left < 0 || r.right > innerWidth)
      el.scrollIntoView({
        block: 'center',
        inline: 'nearest',
        behavior: still() ? 'instant' : 'smooth',
      });
  },
};
const room = () =>
  Number.parseFloat(document.documentElement.style.getPropertyValue('--voice-room')) || 0;

/** Follows which layer is open and where a running match's stage is. */
function useSpot() {
  const modal = useModal();
  const read = () => {
    const stage = document.querySelector('.play:not([data-setup]) > .play-main > .play-stage');
    return { layer: layerNow(), stage: (stage?.parentElement as HTMLElement | null) ?? null };
  };
  const [spot, set] = useState(read);
  useEffect(() => {
    const check = () => {
      const next = read();
      set((was) => (was.layer === next.layer && was.stage === next.stage ? was : next));
    };
    check();
    const o = new MutationObserver(check);
    o.observe(document.body, { childList: true, subtree: true });
    return () => o.disconnect();
  }, [modal]);
  return { modal, ...spot };
}

export function Navigator() {
  const n = useNavigation();
  return n.on && n.reader ? <Running reader={n.reader} /> : null;
}

function Running({ reader }: { reader: VoiceReader }) {
  const session = useSession();
  const games = useGames();
  const list = games.status === 'ready' ? games.data.data : null;
  const catalog = useMemo(() => (list ? catalogOf(list) : null), [list]);
  const places = useMemo(() => placesFor(session), [session.actor, session.flags]);
  const around = useRef<Around>({ catalog, places });
  around.current = { catalog, places };
  const release = useRef(() => {});
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const stop = share({ read: (heard) => outsideOf(around.current, heard), over }, () =>
      release.current(),
    );
    setReady(true);
    return stop;
  }, []);

  const { match } = useShared();
  const { modal, layer, stage } = useSpot();
  if (!ready || (match && !layer)) return null;
  return (
    <Live
      key={match ? 'lent' : 'own'}
      reader={reader}
      around={around}
      release={release}
      lent={match}
      modal={modal}
      stage={match ? null : stage}
    />
  );
}

function Live({
  reader,
  around,
  release,
  lent,
  modal,
  stage,
}: {
  reader: VoiceReader;
  around: { current: Around };
  release: { current: () => void };
  lent: boolean;
  modal: HTMLElement | null;
  stage: HTMLElement | null;
}) {
  const { prefs } = useVoice();
  const r = useRecognizer();
  const typed = r === null || prefs.type;
  const [control, set] = useState<Control | null>(null);
  const dock = useRef<HTMLElement>(null);
  const into = modal ?? stage ?? document.body;

  useEffect(() => {
    if (r === undefined) return;
    const mic = r && !typed ? sharedMic(r) : null;
    const giveBack = lent && mic ? borrow(mic) : null;
    const c = createNavigator(() => around.current, {
      ...usual(),
      decide: decider(null, reader),
      recognizer: mic,
      wide: () => Math.min(560, (dock.current?.clientWidth || innerWidth) - 16),
    });
    let open = true;
    const end = () => {
      if (!open) return;
      open = false;
      if (mic && !lent) carry(c.listening());
      if (mic) mic.hand(c.close);
      else c.close();
      giveBack?.();
    };
    if (!lent) release.current = end;
    set(c);
    const usualStart = !(voiceState().prefs.once || document.hidden);
    if (typed || (!document.hidden && (lent ? holding() : carries(usualStart)))) c.start();
    mic?.free();
    let hidden = false;
    const hide = () => {
      if (typed) return;
      if (document.hidden) {
        hidden = c.listening();
        c.pause();
        mic?.close();
      } else if (hidden && !lent && !host.ear) {
        // Coming back to the tab carries on, unless the player had paused.
        hidden = false;
        c.start();
      }
    };
    document.addEventListener('visibilitychange', hide);
    return () => {
      document.removeEventListener('visibilitychange', hide);
      end();
      set(null);
    };
  }, [r, typed, reader, lent, around, release]);

  const face = useSyncExternalStore(control?.subscribe ?? none, () => control?.get() ?? WAITING);
  const split = !!stage && !modal;
  // Holds the dock's place under a match while a dialog has it, so the game keeps its size.
  const held = useRef(0);
  useLayoutEffect(() => {
    if (split && dock.current) held.current = dock.current.offsetHeight;
  });
  // Moving between places mounts the dock anew, so its room is measured again there.
  const [at, setAt] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setAt(into), [into]);
  useRoom(dock, split && at === into, face);

  // Keeps the end of the page and whatever floats there clear of the pill.
  useLayoutEffect(() => {
    const el = dock.current;
    if (!el || split || modal) return;
    const root = document.documentElement;
    const measure = () => {
      const bar = document.querySelector<HTMLElement>('.topbar > .nav');
      const lift = bar && getComputedStyle(bar).position === 'fixed' ? bar.offsetHeight : 0;
      root.style.setProperty('--voice-lift', `${lift}px`);
      root.style.setProperty(
        '--voice-room',
        `${Number.parseFloat(getComputedStyle(el).minHeight) + lift}px`,
      );
      root.setAttribute('data-voice-nav', '');
    };
    measure();
    const o = new MutationObserver(measure);
    o.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
    addEventListener('resize', measure);
    return () => {
      o.disconnect();
      removeEventListener('resize', measure);
      root.removeAttribute('data-voice-nav');
      root.style.removeProperty('--voice-room');
      root.style.removeProperty('--voice-lift');
    };
  }, [split, modal, typed]);

  const spacer =
    stage && modal && held.current
      ? createPortal(
          <div
            className="voice-dock"
            data-split=""
            data-typed={typed || undefined}
            style={{ height: held.current }}
          />,
          stage,
          'held',
        )
      : null;
  return [
    spacer,
    createPortal(
      <section
        ref={dock}
        className="voice-dock"
        aria-label="Voice navigation"
        data-replay="block"
        data-nav={modal ? 'dialog' : split ? 'match' : 'page'}
        data-typed={typed || undefined}
      >
        <Docked
          control={control}
          face={face}
          typed={typed}
          what="command"
          both={lent ? carry : undefined}
        >
          <Marks control={control} dock={dock} over={over} />
        </Docked>
      </section>,
      into,
      'dock',
    ),
  ];
}
