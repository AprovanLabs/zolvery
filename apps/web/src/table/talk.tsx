// A table inside a chat whose app sends bubbles when the page asks.
import { useEffect, useMemo, useSyncExternalStore } from 'react';
import type {
  ChatTable,
  GameDetail,
  HoldNotifications,
  LiveMatch,
  SentNotifications,
  Table,
  TableAction,
  TurnReason,
} from 'zolvery/platform';
import { api } from '../app/api';
import { type ChatHost, host } from '../app/host';
import { Button, Icon } from '../app/ui';
import type { MoveWatch } from '../boards/live';
import { bubblePath, chatTable, chatTurns, momentOf, sendLabel } from './chat';

/** How long a move waits for notifications to be held. */
const HOLD_WAIT = 1500;
/** A hold lasts 15 seconds on the server. */
const HOLD_AGAIN = 8000;
/** Lets the last move land before the chat hears of the end. */
const SETTLE = 900;

type Delivery = 'idle' | 'sending' | 'sent' | 'staged' | 'owed' | 'failed';

const TELLS: TableAction[] = ['forfeit', 'claim', 'rematch', 'start'];

/** Ties one table to the chat around it. */
export function talkAbout(chat: ChatHost, id: string, game: GameDetail, me: string | null) {
  const turns = chatTurns(me);
  const listeners = new Set<() => void>();
  let shown = '';
  let now: { at: string; how: Delivery } = { at: '', how: 'idle' };
  let held = 0;
  let holding: Promise<unknown> | null = null;
  let later: ReturnType<typeof setTimeout> | undefined;
  let closed = false;

  const set = (at: string, how: Delivery) => {
    now = { at, how };
    for (const l of listeners) l();
  };
  const told = () =>
    api('/notifications/sent', { table: id } satisfies SentNotifications).catch(() => {});

  const hold = async () => {
    const t = turns.get();
    if (!t?.pace || t.players.length < 2) return;
    if (Date.now() - held < HOLD_AGAIN) {
      await holding;
      return;
    }
    held = Date.now();
    const ask = api('/notifications/hold', { table: id } satisfies HoldNotifications).catch(
      () => {},
    );
    holding = Promise.race([ask, new Promise((r) => setTimeout(r, HOLD_WAIT))]);
    await holding;
  };

  const show = (): ChatTable | null => {
    const t = turns.get();
    if (!t) return null;
    const c = chatTable(t, game, me);
    const key = JSON.stringify(c);
    if (key !== shown) {
      shown = key;
      chat.show(c);
    }
    return c;
  };

  const landed = (c: ChatTable, how: string) => {
    if (how === 'sent') {
      held = 0;
      void told();
    }
    const is: Delivery =
      how === 'sent' || how === 'staged' ? how : how === 'failed' ? 'failed' : 'owed';
    if (how === 'failed') host.feel?.('warning');
    set(momentOf(c), is);
  };

  const heard = (reason: TurnReason | null) => {
    const c = show();
    if (!reason || !c || closed) return;
    const at = momentOf(c);
    set(at, 'sending');
    const go = async () => {
      if (closed) return;
      const out = await chat.done(reason, c);
      if (now.at === at && now.how === 'sending') landed(c, out);
      else if (out === 'sent') void told();
    };
    clearTimeout(later);
    if (reason === 'over') later = setTimeout(go, SETTLE);
    else void go();
  };

  const watch: MoveWatch = {
    before: hold,
    after: (m: LiveMatch) => heard(turns.moved(m)),
  };

  return {
    watch,
    get: () => now,
    subscribe(l: () => void) {
      listeners.add(l);
      return () => void listeners.delete(l);
    },
    start() {
      closed = false;
      const off = chat.on((table, sent) => {
        if (table !== id) return;
        const c = show();
        if (!c) return;
        if (sent) landed(c, 'sent');
        else set(momentOf(c), 'owed');
      });
      return () => {
        closed = true;
        clearTimeout(later);
        off();
      };
    },
    take: (t: Table) => heard(turns.take(t)),
    /** Runs a table action, telling the chat of what concerns it. */
    async act(action: TableAction, run: () => Promise<void>, latest: () => Table | null) {
      if (!TELLS.includes(action)) return run();
      await hold();
      await run();
      const t = latest();
      if (t) heard(turns.acted(action, t));
    },
    async send() {
      const c = show();
      if (!c) return;
      const was = now;
      const at = momentOf(c);
      if (was.at === at && was.how === 'sending') return;
      set(at, 'sending');
      const out = await chat.send(c, location.origin + bubblePath(c));
      if (now.at !== at || now.how !== 'sending') return;
      if (out === 'cancelled') set(was.at, was.how);
      else landed(c, out);
    },
    /** The table as this page knows it, which may be a move ahead. */
    latest(t: Table) {
      const known = turns.get();
      return known && known.rev >= t.rev ? known : t;
    },
  };
}
export type Talk = ReturnType<typeof talkAbout>;

/** Follows a table for the chat around the page. Null anywhere else. */
export function useTalk(table: Table, game: GameDetail, me: string | null): Talk | null {
  const talk = useMemo(
    () => (host.talk ? talkAbout(host.talk, table.id, game, me) : null),
    [table.id, game, me],
  );
  useEffect(() => talk?.start(), [talk]);
  useEffect(() => talk?.take(table), [talk, table]);
  return talk;
}

function useDelivery(talk: Talk, c: ChatTable): Delivery {
  const now = useSyncExternalStore(talk.subscribe, talk.get);
  return now.at === momentOf(c) ? now.how : 'idle';
}

const NOTE: Partial<Record<Delivery, string>> = {
  sending: 'Sending…',
  sent: 'Sent',
  staged: 'Ready to send in the chat',
  owed: 'Tap to send it to the chat',
  failed: "That didn't send. Try again.",
};

/** Sends the table to the chat. */
export function SendToChat({
  talk,
  table,
  game,
  me,
  calm,
  inRow,
}: {
  talk: Talk;
  table: Table;
  game: GameDetail;
  me: string | null;
  /** Keeps the button quiet unless something waits to be sent. */
  calm?: boolean;
  /** Fits the button to `SendRow`, whose words carry the check. */
  inRow?: boolean;
}) {
  const t = talk.latest(table);
  const how = useDelivery(talk, chatTable(t, game, me));
  const label = sendLabel(t, game, me);
  if (!label) return null;
  const done = how === 'sent' || how === 'staged';
  const urgent = how === 'owed' || how === 'failed' || (!calm && !done);
  return (
    <Button
      kind={urgent ? 'primary' : calm ? 'quiet' : 'secondary'}
      disabled={how === 'sending'}
      onClick={() => talk.send()}
    >
      {!(inRow && done) && <Icon name={done ? 'check' : 'chat'} />}
      {done ? 'Send again' : label}
    </Button>
  );
}

/** What the row under a game says beside its button. The button speaks for the rest. */
const BESIDE: Partial<Record<Delivery, string>> = {
  sending: 'Sending…',
  sent: 'Sent',
  staged: 'Ready to send in the chat',
  failed: "That didn't send.",
};

/** The way to pass a turn on to the chat. Keeps one height throughout. */
export function SendRow(props: { talk: Talk; table: Table; game: GameDetail; me: string | null }) {
  const { talk, game, me } = props;
  const c = chatTable(talk.latest(props.table), game, me);
  const how = useDelivery(talk, c);
  const done = how === 'sent' || how === 'staged';
  const note = BESIDE[how];
  return (
    <section className="table-talk" aria-label="Chat" data-how={how}>
      <p role="status" className={note ? undefined : 'sr-only'}>
        {how === 'sent' && <Icon name="check" />}
        {note ?? NOTE[how]}
      </p>
      <SendToChat {...props} calm={c.myTurn || done} inRow />
    </section>
  );
}

/** Says what became of a bubble, where no send row does. */
export function DeliveryNote({
  talk,
  table,
  game,
  me,
}: {
  talk: Talk;
  table: Table;
  game: GameDetail;
  me: string | null;
}) {
  const how = useDelivery(talk, chatTable(talk.latest(table), game, me));
  const note = NOTE[how];
  return note ? (
    <p className="hint table-told" role="status">
      {note}
    </p>
  ) : null;
}
