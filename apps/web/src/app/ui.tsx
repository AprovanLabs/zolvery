// Building blocks for app pages. See DESIGN.md.
import {
  type ButtonHTMLAttributes,
  type ComponentType,
  type CSSProperties,
  createContext,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createPortal } from 'react-dom';
import {
  type GoneReason,
  initial,
  type LinkPreview,
  PREVIEW_SIZE,
  picturePath,
} from 'zolvery/platform';
import {
  api,
  explain,
  GivenContext,
  type Loaded,
  outsideApp,
  SessionContext,
  useLoad,
} from './api';
import { refusedFor } from './entitlements';
import { host, type Shared, type ShareOutcome, shareText } from './host';
import { Icon, type IconName } from './icons';
import { later as deferred } from './later';
import logo from './logo.svg';
import { menuAt } from './menus';
import { leaves, useLeave } from './motion';
import { usePicture } from './pictures';
import { toldShared } from './progress';
import { nav, Slot } from './registry';
import { type Back, canGoBack, goBack, Link, usePath } from './router';
import { admits } from './shell';

export { Icon, type IconName };

type Kind = 'primary' | 'secondary' | 'quiet';

export function Button({
  kind = 'secondary',
  small,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { kind?: Kind; small?: boolean }) {
  return (
    <button
      type="button"
      className={`btn btn-${kind} ${small ? 'btn-small ' : ''}${className ?? ''}`}
      {...rest}
    />
  );
}

export function ButtonLink({
  to,
  kind = 'primary',
  small,
  steps,
  deeper,
  label,
  children,
}: {
  to: string;
  kind?: Kind;
  small?: boolean;
  /** A fuller name for screen readers. */
  label?: string;
  /** Returns through history, as a `Back` does. */
  steps?: number;
  /** Leads back here even when only the query changes. */
  deeper?: boolean;
  children: ReactNode;
}) {
  return (
    <Link
      to={to}
      steps={steps}
      deeper={deeper}
      aria-label={label}
      className={`btn btn-${kind}${small ? ' btn-small' : ''}`}
    >
      {children}
    </Link>
  );
}

/** Where `BarButton`s inside are drawn: as icons alone, or labeled in a menu. */
const BarLook = createContext<'icons' | 'menu' | null>(null);

/**
 * An action in the top bar. On phones, when `compact`, and inside `BarIcons`
 * only the icon shows. `title` gives a fuller hint than the label.
 */
export function BarButton({
  icon,
  label,
  to,
  compact,
  filled,
  title = label,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  to?: string;
  compact?: boolean;
  filled?: boolean;
}) {
  const look = useContext(BarLook);
  const bare = look ? look === 'icons' : compact;
  const className = `btn-quiet bar-btn${bare ? ' bar-compact' : ''}${filled ? ' bar-filled' : ''}`;
  const hint = look === 'icons' ? { 'data-tip': title } : look ? {} : { title };
  const inner = (
    <>
      <Icon name={icon} filled={filled} />
      <span className="bar-label">{label}</span>
    </>
  );
  return to ? (
    <Link to={to} className={`btn ${className}`} {...hint}>
      {inner}
    </Link>
  ) : (
    <Button kind="quiet" className={className} {...hint} {...rest}>
      {inner}
    </Button>
  );
}

/** Zolvery's logo. The words beside it name it. */
export const Logo = ({ size }: { size: number }) => (
  <img className="logo" src={logo} width={size} height={size} alt="" />
);

/** A game's icon, or its initial when it has none or it fails to load. */
export function GameIcon({
  src,
  name,
  size = 44,
  lazy,
}: {
  src: string | null;
  name: string;
  size?: number;
  /** Waits until the icon nears the screen, for long lists. */
  lazy?: boolean;
}) {
  const [broken, setBroken] = useState<string | null>(null);
  return src && src !== broken ? (
    <img
      className="game-icon"
      src={src}
      onError={() => setBroken(src)}
      width={size}
      height={size}
      alt=""
      loading={lazy ? 'lazy' : undefined}
      decoding={lazy ? 'async' : undefined}
    />
  ) : (
    <span
      className="game-icon game-icon-blank"
      style={{ width: size, height: size, fontSize: size * 0.42 }}
      aria-hidden="true"
    >
      {initial(name)}
    </span>
  );
}

/** A player's profile picture, or their initial when there is none to show. */
export function Avatar({
  name,
  player,
  large,
}: {
  name: string;
  /** The player's id. Leave it out for computer players and guests. */
  player?: string | null;
  large?: boolean;
}) {
  const picture = usePicture(player);
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span
      className={large ? 'avatar avatar-large' : 'avatar'}
      aria-hidden="true"
      data-replay="block"
    >
      {picture && picture !== broken ? (
        <img src={picturePath(picture)} alt="" onError={() => setBroken(picture)} />
      ) : (
        initial(name)
      )}
    </span>
  );
}

/**
 * What recordings of visits show of an element and all inside it. The nearest
 * mark wins. `show` keeps text readable, `hide` masks it as unmarked text is
 * masked and shows toggles as off, and `block` leaves the whole element out.
 */
export type Replay = 'show' | 'hide' | 'block';

/** A list of `Row`s. */
export const Rows = ({ children }: { children: ReactNode }) => <ul className="rows">{children}</ul>;

/**
 * Turns the rows inside into choices, with a check on the `chosen` one. `take`
 * hears where a choice leads. Without it, the address loads afresh for an app to catch.
 * With `many`, each row turns its own choice on or off.
 */
export const Choosing = createContext<{ take?: (to: string) => void; many?: boolean } | null>(null);

/** One item of a list: a game, a player, or anything with a name and a line under it. */
export function Row({
  to,
  icon,
  title,
  about,
  detail,
  status,
  strong,
  actions,
  chosen,
  replay,
  hideDetail,
  hideStatus,
}: {
  to?: string;
  icon?: ReactNode;
  title: ReactNode;
  /** A sentence or two under the title. */
  about?: string;
  detail?: ReactNode;
  /** A short word at the end. */
  status?: ReactNode;
  /** Draws attention to the status. */
  strong?: boolean;
  /** Controls beside the row. */
  actions?: ReactNode;
  /** Inside `Choosing`, whether this is the current choice. */
  chosen?: boolean;
  replay?: Replay;
  /** Masks the detail in recordings. */
  hideDetail?: boolean;
  /** Masks the status in recordings. */
  hideStatus?: boolean;
}) {
  const choosing = useContext(Choosing);
  const inner = (
    <>
      {icon}
      <span className="row-text">
        <span>{title}</span>
        {about && <span className="row-about">{about}</span>}
        {detail && <small data-replay={hideDetail ? 'hide' : undefined}>{detail}</small>}
      </span>
      {status && (
        <span
          className="row-status"
          data-strong={strong || undefined}
          data-replay={hideStatus ? 'hide' : undefined}
        >
          {status}
        </span>
      )}
      {choosing
        ? (chosen || choosing.many) && (
            <span className="row-chosen" data-off={!chosen || undefined}>
              {chosen && <Icon name="check" size={13} />}
            </span>
          )
        : to && !actions && <Icon name="next" />}
    </>
  );
  return (
    <li data-replay={replay}>
      {to && choosing?.many ? (
        <button
          type="button"
          className="row"
          aria-pressed={!!chosen}
          onClick={() => choosing.take?.(to)}
        >
          {inner}
        </button>
      ) : to ? (
        <Link
          to={to}
          className="row"
          away={!!choosing && !choosing.take}
          onClick={
            choosing?.take &&
            ((e) => {
              if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
              e.preventDefault();
              choosing.take?.(to);
            })
          }
          aria-current={(choosing && chosen) || undefined}
        >
          {inner}
        </Link>
      ) : (
        <span className="row">{inner}</span>
      )}
      {actions}
    </li>
  );
}

/** A small icon control beside a `Row`. */
export function RowButton({
  icon,
  label,
  hint = label,
  filled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: IconName;
  label: string;
  hint?: string;
  filled?: boolean;
}) {
  return (
    <button type="button" className="row-btn" aria-label={label} title={hint} {...rest}>
      <Icon name={icon} filled={filled} />
    </button>
  );
}

/** Whether a control stands in a top bar turned into a rail at the side. */
const inRail = (el: Element) => {
  const bar = el.closest('.topbar');
  return !!bar && getComputedStyle(bar).flexDirection === 'column';
};

/** Milliseconds a pointer rests on an icon before its name shows. */
const TIP_WAIT = 350;
/** Milliseconds after one name goes in which the next shows at once. */
const TIP_WARM = 400;

/** The name of an icon control, beside it. The control carries the same name for assistive technology. */
function Tip({ of }: { of: HTMLElement }) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(of.dataset.tip);
  useLayoutEffect(() => {
    const tip = ref.current!;
    const at = of.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = tip;
    const wide = document.documentElement.clientWidth;
    const rail = inRail(of);
    const left = rail ? at.right + 8 : at.left + (at.width - w) / 2;
    const top = rail ? at.top + (at.height - h) / 2 : at.bottom + 6;
    tip.style.left = `${Math.max(8, Math.min(left, wide - w - 8))}px`;
    tip.style.top = `${Math.max(8, Math.min(top, innerHeight - h - 8))}px`;
    tip.toggleAttribute('data-beside', rail);
  }, [of, text]);
  useEffect(() => {
    setText(of.dataset.tip);
    const o = new MutationObserver(() => setText(of.dataset.tip));
    o.observe(of, { attributeFilter: ['data-tip'] });
    return () => o.disconnect();
  }, [of]);
  return createPortal(
    <div
      ref={ref}
      className="tip"
      aria-hidden="true"
      data-replay={of.closest('[data-replay]')?.getAttribute('data-replay') ?? undefined}
    >
      {text}
    </div>,
    document.body,
  );
}

/**
 * Draws the `BarButton`s inside as icons alone at every width. Resting a
 * pointer on one, or reaching it with the keyboard, shows its name.
 */
export function BarIcons({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<HTMLElement | null>(null);
  useEffect(() => {
    const group = ref.current!;
    let wait: ReturnType<typeof setTimeout> | undefined;
    let on: HTMLElement | null = null;
    let gone = -Infinity;
    // Pressing a control puts its name away until the pointer moves on.
    let pressed: HTMLElement | null = null;
    const find = (t: EventTarget | null) => {
      const el = t instanceof Element ? t.closest<HTMLElement>('[data-tip]') : null;
      return el && group.contains(el) ? el : null;
    };
    const hide = () => {
      clearTimeout(wait);
      if (on) gone = performance.now();
      on = null;
      setTip(null);
    };
    const show = (el: HTMLElement) => {
      clearTimeout(wait);
      if (!el.isConnected || el.getAttribute('aria-expanded') === 'true') return;
      on = el;
      setTip(el);
    };
    const over = (e: globalThis.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = find(e.target);
      if (!el || el === on || el === pressed) return;
      clearTimeout(wait);
      if (on || performance.now() - gone < TIP_WARM) show(el);
      else wait = setTimeout(() => show(el), TIP_WAIT);
    };
    const out = (e: globalThis.PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = find(e.target);
      if (!el || el === find(e.relatedTarget)) return;
      pressed = null;
      hide();
    };
    const press = (e: Event) => {
      pressed = find(e.target);
      hide();
      gone = -Infinity;
    };
    const focus = (e: FocusEvent) => {
      const el = find(e.target);
      if (el && el !== pressed && el.matches(':focus-visible')) show(el);
    };
    const blur = (e: FocusEvent) => {
      if (find(e.target) === on) hide();
    };
    const key = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') hide();
      else if (e.key === 'Enter' || e.key === ' ') press(e);
      else if (e.key === 'Tab') pressed = null;
    };
    const heard: [EventTarget, string, (e: never) => void][] = [
      [group, 'pointerover', over],
      [group, 'pointerout', out],
      [group, 'pointerdown', press],
      [group, 'focusin', focus],
      [group, 'focusout', blur],
      [group, 'keydown', key],
      [window, 'resize', hide],
      [window, 'scroll', hide],
    ];
    for (const [t, n, f] of heard) t.addEventListener(n, f as EventListener);
    return () => {
      clearTimeout(wait);
      for (const [t, n, f] of heard) t.removeEventListener(n, f as EventListener);
    };
  }, []);
  return (
    <div ref={ref} className="bar-icons">
      <BarLook value="icons">{children}</BarLook>
      {tip && <Tip of={tip} />}
    </div>
  );
}

/** Closes the floating menu that is open, if any. */
let floating: (() => void) | null = null;

/** The open list of a `Menu`, floating beside its control or filling a sheet. */
function MenuList({
  id,
  label,
  control,
  sheet,
  keys,
  hold,
  onClose,
  children,
}: {
  id: string;
  label: string;
  control: HTMLElement;
  sheet: boolean;
  keys: boolean;
  /** Moves actions kept elsewhere into the list. */
  hold?: (el: HTMLElement) => void;
  onClose: (refocus: boolean) => void;
  children?: ReactNode;
}) {
  const ref = useLeave<HTMLFieldSetElement>(!sheet);
  const close = useRef(onClose);
  close.current = onClose;
  const items = () => [
    ...ref.current!.querySelectorAll<HTMLElement>('.folded > .bar-btn:not(:disabled)'),
  ];
  useLayoutEffect(() => {
    const list = ref.current!;
    hold?.(list);
    if (sheet) return;
    const stop = follow(list, control, true);
    (keys ? (items()[0] ?? list) : list).focus({ preventScroll: true });
    const away = () => close.current(true);
    // Heard anywhere, since a busy action can drop focus.
    const esc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      away();
    };
    floating = away;
    addEventListener('keydown', esc, true);
    return () => {
      if (floating === away) floating = null;
      removeEventListener('keydown', esc, true);
      stop();
    };
  }, []);
  const onKeyDown = (e: KeyboardEvent) => {
    const all = items();
    const at = all.indexOf(document.activeElement as HTMLElement);
    const go = (i: number) => all[(i + all.length) % all.length]?.focus({ preventScroll: true });
    switch (e.key) {
      case 'ArrowDown':
        go(at + 1);
        break;
      case 'ArrowUp':
        go(at < 0 ? -1 : at - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(-1);
        break;
      case 'Tab':
        if (!sheet) onClose(true);
        return;
      default:
        return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <fieldset
      ref={ref}
      id={id}
      className="pick-list menu-list"
      aria-label={label}
      tabIndex={-1}
      data-sheet={sheet || undefined}
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        const to = e.relatedTarget;
        if (!sheet && to && to !== control && !e.currentTarget.contains(to)) onClose(false);
      }}
    >
      {children}
    </fieldset>
  );
}

/**
 * Keeps `BarButton`s that the top bar leaves out. Render `held` and `keep`
 * on the page, where `keep` holds them out of sight. Then render `show` inside
 * a dialog to place them there in a labeled row, or `menu` in the top bar for
 * a More button that lists them. They stay mounted either way, so a dialog one
 * of them opens outlives the one they were shown in.
 * `leave` is called when one of them opens a dialog of its own.
 */
export function useFolded(buttons: ReactNode, leave: () => void) {
  const [box] = useState(() => {
    if (typeof document === 'undefined') return null;
    const el = document.createElement('div');
    el.className = 'folded';
    return el;
  });
  const home = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<HTMLDivElement | null>(null);
  const [any, setAny] = useState(false);
  const left = useRef(leave);
  left.current = leave;
  const shut = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    if (box) (place ?? home.current)?.append(box);
  }, [box, place]);
  useLayoutEffect(() => {
    if (!box) return;
    const count = () => setAny(!!box.querySelector(':scope > .bar-btn'));
    count();
    const o = new MutationObserver(count);
    o.observe(box, { childList: true });
    return () => o.disconnect();
  }, [box]);
  useEffect(() => {
    if (!box) return;
    const heard = (e: Event) => {
      const b = (e.target as Element).closest('.bar-btn');
      if (b?.parentElement !== box) return;
      const opens = b.getAttribute('aria-haspopup') === 'dialog';
      // A switch stays in view, so its new state is seen.
      if (opens || !b.hasAttribute('aria-pressed')) shut.current?.();
      if (opens) left.current();
    };
    // Heard first, so the button's own handler has the last word.
    box.addEventListener('click', heard, true);
    return () => box.removeEventListener('click', heard, true);
  }, [box]);
  return {
    keep: <div ref={home} className="folded-home" />,
    show: <div ref={setPlace} className="folded-place" />,
    menu: box && any && <MoreMenu box={box} shut={shut} />,
    held: box && createPortal(<BarLook value="menu">{buttons}</BarLook>, box),
  };
}

/** A More button that lists the actions in `box`: floating beside it, or in a sheet on phones. */
function MoreMenu({ box, shut }: { box: HTMLElement; shut: { current: (() => void) | null } }) {
  const id = useId();
  const { open, show, close } = useFloating();
  const home = useRef<HTMLElement | null>(null);
  shut.current = open ? () => close(true) : null;
  const hold = (list: HTMLElement) => {
    if (box.parentElement !== list) home.current = box.parentElement;
    list.append(box);
  };
  useLayoutEffect(() => {
    if (open) return;
    if (home.current && !box.isConnected) home.current.append(box);
    home.current = null;
  }, [open]);
  useEffect(
    () => () => {
      shut.current = null;
      if (home.current && !box.isConnected) home.current.append(box);
    },
    [],
  );
  const list = open && <MenuList id={id} label="More" {...open} hold={hold} onClose={close} />;
  return (
    <>
      <BarButton
        icon="more"
        label="More"
        data-more
        aria-expanded={!!open}
        aria-controls={open ? id : undefined}
        onClick={(e) => (open ? close(true) : show(e.currentTarget, e.detail === 0))}
        onKeyDown={(e) => {
          if (open || e.key !== 'ArrowDown') return;
          e.preventDefault();
          show(e.currentTarget, true);
        }}
      />
      {list && (
        <Floating control={open.control} sheet={open.sheet} title="More" onClose={close}>
          {list}
        </Floating>
      )}
    </>
  );
}

/** One thing a `Menu` offers. */
export interface MenuItem {
  label: string;
  icon: IconName;
  run: () => void;
}

/** How long a menu waits for its items before opening without them. */
const PATIENCE = 400;

/** The actions of a `Menu`, placed again when more arrive. */
function MenuItems({
  items,
  note,
  control,
  sheet,
  keys,
  onClose,
}: {
  items: readonly MenuItem[];
  note?: ReactNode;
  control: HTMLElement;
  sheet: boolean;
  keys: boolean;
  onClose: (refocus: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!sheet) place(ref.current!.parentElement!, control, true);
  }, [items.length, !!note]);
  return (
    <div ref={ref} className="folded">
      <BarLook value="menu">
        {items.map((item, i) => (
          <BarButton
            key={item.label}
            data-autofocus={(keys && i === 0) || undefined}
            icon={item.icon}
            label={item.label}
            onClick={() => {
              onClose(true);
              item.run();
            }}
          />
        ))}
      </BarLook>
      {note && <div className="menu-note">{note}</div>}
    </div>
  );
}

/**
 * A quiet button beside a row that opens a few things to do with it: floating
 * beside it, or in a sheet on phones.
 */
export function Menu({
  label,
  title = label,
  items,
  note,
  disabled,
  onOpen,
}: {
  /** Names the button. */
  label: string;
  /** Heads the sheet on phones. */
  title?: string;
  items: readonly MenuItem[];
  /** Stands in for items still on their way, or says why there are none. */
  note?: ReactNode;
  disabled?: boolean;
  /** Gathers the items. The menu waits a moment for them before it opens. */
  onOpen?: () => Promise<unknown> | undefined;
}) {
  const id = useId();
  const { open, show, close } = useFloating();
  const waiting = useRef(false);
  const begin = async (control: HTMLElement, keys: boolean) => {
    if (waiting.current) return;
    const ready = onOpen?.();
    if (ready) {
      waiting.current = true;
      await Promise.race([ready, new Promise((r) => setTimeout(r, PATIENCE))]);
      waiting.current = false;
      if (!control.isConnected) return;
    }
    show(control, keys);
  };
  return (
    <>
      <RowButton
        icon="more"
        filled
        label={label}
        hint="Options"
        data-menu
        aria-expanded={!!open}
        aria-controls={open ? id : undefined}
        disabled={disabled}
        onClick={(e) => (open ? close(true) : begin(e.currentTarget, e.detail === 0))}
        onKeyDown={(e) => {
          if (open || (e.key !== 'ArrowDown' && e.key !== 'ArrowUp')) return;
          e.preventDefault();
          e.stopPropagation();
          void begin(e.currentTarget, true);
        }}
      />
      {open && (
        <Floating control={open.control} sheet={open.sheet} title={title} onClose={close}>
          <MenuList id={id} label={label} {...open} onClose={close}>
            <MenuItems items={items} note={note} {...open} onClose={close} />
          </MenuList>
        </Floating>
      )}
    </>
  );
}

/** Dialogs open now, the topmost last. */
const modals: HTMLDialogElement[] = [];
const modalWatchers = new Set<() => void>();
const watchModals = (l: () => void) => {
  modalWatchers.add(l);
  return () => {
    modalWatchers.delete(l);
  };
};
const topModal = () => modals.at(-1) ?? null;
const tellModals = () => {
  for (const l of modalWatchers) l();
};

/** The topmost open dialog, or null. */
export const useModal = () => useSyncExternalStore(watchModals, topModal, () => null);
export const modalNow = topModal;

/** Closes the topmost dialog or menu. False when none is open. */
export function dismiss() {
  const d = topModal();
  if (!d) {
    floating?.();
    return !!floating;
  }
  d.dispatchEvent(new Event('cancel', { cancelable: true }));
  return true;
}

/** A passing notice at the foot of the page. */
export function Toast({
  icon,
  alert,
  children,
  action,
  close = 'Dismiss',
  lasts,
  onClose,
}: {
  icon?: IconName;
  alert?: boolean;
  children: ReactNode;
  action?: ReactNode;
  close?: string;
  /** Milliseconds before it closes by itself. */
  lasts?: number;
  onClose: () => void;
}) {
  const done = useRef(onClose);
  done.current = onClose;
  useEffect(() => {
    if (!lasts) return;
    const t = setTimeout(() => done.current(), lasts);
    return () => clearTimeout(t);
  }, [lasts]);
  // A modal dialog covers the page, so a problem is told inside it.
  const over = useModal();
  const toast = (
    <div ref={leaves} className="toast" data-replay="hide" role={alert ? 'alert' : 'status'}>
      {icon && <Icon name={icon} />}
      <span>
        {children}
        {alert && <Remedy words={children} />}
      </span>
      {action}
      <Button kind="quiet" aria-label={close} onClick={onClose}>
        <Icon name="close" />
      </Button>
    </div>
  );
  return alert && over ? createPortal(toast, over) : toast;
}

/** A link to another page in a list of settings. */
export const RowLink = ({ to, children }: { to: string; children: ReactNode }) => (
  <Link to={to} className="row-link">
    {children}
    <Icon name="next" />
  </Link>
);

/** Offers more after a refusal for want of something a plan gives. */
function Remedy({ words }: { words: ReactNode }) {
  const action = refusedFor(words);
  return action ? <Slot name="upgrade" props={{ action, as: 'after', optional: true }} /> : null;
}

/** What went wrong with an action. */
export const Problem = ({ children }: { children?: ReactNode }) =>
  children ? (
    <p className="problem" role="alert" data-replay="hide">
      {children}
      <Remedy words={children} />
    </p>
  ) : null;

function Nav() {
  const session = useContext(SessionContext);
  const path = usePath();
  const items = nav.filter(
    (n) =>
      admits(n.webOnly, session?.actor ?? null) && (!n.show || (session && n.show(session.actor))),
  );
  if (items.length < 2) return null;
  return (
    <nav className="nav" aria-label="Main">
      {items.map((n) => {
        const here = n.to === '/' ? path === '/' : path === n.to || path.startsWith(`${n.to}/`);
        return (
          <Link key={n.to} to={n.to} aria-current={here ? 'page' : undefined}>
            <Icon name={n.icon} size={18} />
            {n.label}
          </Link>
        );
      })}
    </nav>
  );
}

/** A page with the standard top bar. Pages without `back` show the main navigation. */
export function Page({
  title,
  icon,
  back,
  actions,
  narrow,
  alone,
  replay,
  children,
}: {
  title?: string;
  icon?: string | null;
  back?: Back;
  actions?: ReactNode;
  /** Lines the top bar up with a single centered column. */
  narrow?: boolean;
  /** Leaves out the top bar, for a page that leads nowhere else. */
  alone?: boolean;
  /** `show` keeps the title and the top bar's controls readable in recordings. */
  replay?: Replay;
  children: ReactNode;
}) {
  const given = useContext(GivenContext);
  useEffect(() => {
    document.title = title ? `${title} · Zolvery` : 'Zolvery';
  }, [title]);
  // Prerendered pages keep only their content.
  if (given) return children;
  const heading = title && (
    <h1 className="topbar-title">
      {icon !== undefined && <GameIcon src={icon} name={title} size={30} />}
      <span>{title}</span>
    </h1>
  );
  if (alone)
    return (
      <div className="page" data-narrow={narrow || undefined}>
        {children}
      </div>
    );
  // At the root of a native app's tab, the page draws the way back itself.
  if (host.root)
    return (
      <div className="page" data-narrow={narrow || undefined}>
        <header className="topbar" data-replay={replay}>
          {back ? (
            <Button kind="quiet" className="bar-btn back" onClick={() => goBack()}>
              <Icon name="back" />
              <span className="bar-label">Back</span>
            </Button>
          ) : (
            <span className="brand">
              <Logo size={26} />
              Zolvery
            </span>
          )}
          {heading}
          <div className="topbar-end">{actions}</div>
        </header>
        {children}
      </div>
    );
  // A native app draws its own navigation around the page.
  if (host.surface)
    return (
      <div className="page" data-narrow={narrow || undefined}>
        {(title || actions) && (
          <header className="topbar">
            {heading}
            <div className="topbar-end">{actions}</div>
          </header>
        )}
        {children}
      </div>
    );
  return (
    <div className="page" data-narrow={narrow || undefined}>
      <header className="topbar" data-replay={replay}>
        {back ? (
          <Link to={back.to} steps={back.steps} className="btn btn-quiet bar-btn back">
            <Icon name="back" />
            <span className="bar-label">{back.label}</span>
          </Link>
        ) : (
          <Link to="/" className="brand">
            <Logo size={26} />
            Zolvery
          </Link>
        )}
        {!back && <Nav />}
        {heading}
        <div className="topbar-end">
          {actions}
          <Slot name="header" props={{}} />
        </div>
      </header>
      {children}
    </div>
  );
}

export function Notice({
  title,
  art,
  children,
  more,
  action,
  replay,
}: {
  title: string;
  /** A small decorative drawing above the title. */
  art?: ReactNode;
  children?: ReactNode;
  /** A second paragraph. */
  more?: ReactNode;
  action?: ReactNode;
  replay?: Replay;
}) {
  return (
    <div className="notice" role="status" data-replay={replay}>
      {art}
      <h2>{title}</h2>
      {children && <p>{children}</p>}
      {more && <p>{more}</p>}
      {action}
    </div>
  );
}

/** What an address with no page shows. */
export const Missing = () => (
  <Page narrow back={host.root && canGoBack() ? { to: '/', label: 'Back' } : undefined}>
    <Notice title="Nothing here" action={<WayOut />}>
      That page doesn't exist.
    </Notice>
  </Page>
);

/** The way out of a page that has nothing to show. */
export const WayOut = () =>
  host.leave || (host.root && canGoBack()) ? (
    <Button kind="primary" onClick={() => (host.leave ? host.leave() : goBack())}>
      Go back
    </Button>
  ) : (
    <ButtonLink to="/">See all games</ButtonLink>
  );

/** Explains why a page can't be shown, here and to a native app that prefers to say so itself. */
export function Absent({
  reason,
  title,
  art,
  children,
}: {
  reason: GoneReason;
  title: string;
  art?: ReactNode;
  children: string;
}) {
  useEffect(() => {
    void host.unavailable?.(reason, children);
  }, [reason, children]);

  return (
    <Notice title={title} art={art} action={<WayOut />}>
      {children}
    </Notice>
  );
}

/** Stands in for what this phone app leaves out. */
export const Outside = ({ page }: { page?: boolean }) =>
  page ? (
    <Absent reason="notInApp" title="Not in the app">
      This page isn't available in the app.
    </Absent>
  ) : (
    <Absent reason="notInApp" title="Not in the app">
      This game isn't available in the app.
    </Absent>
  );

export function Spinner() {
  return <div className="loading" aria-busy="true" aria-label="Loading" role="status" />;
}

/** Shows loading and error states for loaded data. */
export function Load<T>({
  of,
  loading = <Spinner />,
  children,
}: {
  of: Loaded<T> & { retry: () => void };
  loading?: ReactNode;
  children: (data: T) => ReactNode;
}) {
  if (of.status === 'loading') return loading;
  if (of.status === 'error') {
    if (outsideApp(of.error)) return <Outside />;
    return (
      <Notice title="That didn't load" action={<Button onClick={of.retry}>Try again</Button>}>
        {explain(of.error)}
      </Notice>
    );
  }
  return children(of.data);
}

export function Section({
  title,
  aside,
  implied,
  optional,
  replay,
  children,
}: {
  title: string;
  aside?: ReactNode;
  /** Leaves the title to screen readers while no other section comes before this one. */
  implied?: boolean;
  /** Takes no space while the one `.options` list inside it is empty. */
  optional?: boolean;
  replay?: Replay;
  children: ReactNode;
}) {
  return (
    <section
      className="section"
      data-implied={implied || undefined}
      data-optional={optional || undefined}
      data-replay={replay}
    >
      <h2 className="section-title">
        {title}
        {aside && <span>{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

/** The label of a row, with a line under it when there is more to say. */
function Label({ label, hint, id }: { label: string; hint?: string; id?: string }) {
  if (!hint) return <span>{label}</span>;
  return (
    <span className="kv-text">
      <span id={id && `${id}l`}>{label}</span>
      <small id={id}>{hint}</small>
    </span>
  );
}

/** One labelled value in a list of details. */
export function Detail({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="kv">
      <Label label={label} hint={hint} />
      <b>{children}</b>
    </div>
  );
}

/** A thin bar filled to `value` out of `max`. Words beside it say the same. */
export const Meter = ({ value, max }: { value: number; max: number }) => (
  <span className="meter" aria-hidden="true">
    <span style={{ width: `${max > 0 ? Math.min(100, Math.max(0, (value / max) * 100)) : 0}%` }} />
  </span>
);

/** Shows what a link will look like in a chat, with ways to copy the link and keep its picture. */
function SharePreview({
  of,
  kind,
  file,
  onClose,
}: {
  of: Shared;
  kind: LinkPreview['kind'];
  file: string;
  onClose: () => void;
}) {
  const { pathname, search } = new URL(of.url);
  const loaded = useLoad(of.url, () =>
    api<LinkPreview>(`/preview?path=${encodeURIComponent(pathname + search)}`),
  );
  const [broken, setBroken] = useState(false);
  const p = loaded.status === 'ready' && loaded.data.kind === kind ? loaded.data : null;
  const src = p && !broken ? new URL(p.image.url).pathname : null;
  return (
    <Dialog title="Share" onClose={onClose}>
      {(loaded.status === 'loading' || src) && (
        <div className="share-preview">
          {src ? (
            <img src={src} alt={p!.image.alt} {...PREVIEW_SIZE} onError={() => setBroken(true)} />
          ) : (
            <Spinner />
          )}
        </div>
      )}
      <CopyField
        label="Link"
        value={of.url}
        primary
        share={{ label: 'Share link', title: of.title, text: of.text, bare: of.bare }}
      />
      {src && (
        <a className="btn btn-quiet share-save" href={src} download={`${file}.png`}>
          <Icon name="download" />
          Save image
        </a>
      )}
    </Dialog>
  );
}

/** Shares through the host, or copies where there is no share sheet. */
export function ShareButton({
  of,
  kind,
  small,
  icon = 'share',
  preview,
  onSent,
  label,
  name,
  children,
}: {
  of: Shared;
  kind?: Kind;
  small?: boolean;
  icon?: IconName;
  /** Shows the icon alone as a `RowButton` with this name. */
  label?: string;
  /** Names the button more fully than its text does. */
  name?: string;
  /**
   * Where there is no share sheet, shows the link's preview in a dialog
   * when it is of this kind. `file` names the saved picture.
   */
  preview?: { kind: LinkPreview['kind']; file: string };
  /** Called once it was sent or copied. */
  onSent?: (how: 'sent' | 'copied') => void;
  children?: ReactNode;
}) {
  const [state, setState] = useState<ShareOutcome | null>(null);
  useEffect(() => {
    if (state !== 'copied') return;
    const t = setTimeout(() => setState(null), 2000);
    return () => clearTimeout(t);
  }, [state]);
  const [shown, setShown] = useState(false);
  const copied = state === 'copied';
  const press = {
    'aria-haspopup': preview && !host.sheet() ? ('dialog' as const) : undefined,
    onClick: async () => {
      if (preview && !host.sheet()) return setShown(true);
      const how = await host.share(of);
      if (how === 'cancelled') return;
      setState(how);
      if (how !== 'failed') onSent?.(how);
    },
  };
  return (
    <>
      {label ? (
        <RowButton
          icon={copied ? 'check' : icon}
          label={copied ? 'Copied' : label}
          hint={copied ? 'Copied' : 'Share'}
          {...press}
        />
      ) : (
        <Button kind={kind} small={small} aria-label={copied ? undefined : name} {...press}>
          <Icon name={copied ? 'check' : icon} />
          <span aria-live="polite">{copied ? 'Copied' : children}</span>
        </Button>
      )}
      {shown && preview && <SharePreview of={of} {...preview} onClose={() => setShown(false)} />}
      {state === 'failed' && (
        <Dialog title="Share" onClose={() => setState(null)}>
          <CopyField
            label="Copy this"
            value={shareText(of)}
            multiline={shareText(of) !== of.url}
            primary
          />
        </Dialog>
      )}
    </>
  );
}

/** A strip of status above a game or a leaderboard, with a detail or action at the end. */
export const Strip = ({ children, end }: { children: ReactNode; end: ReactNode }) => (
  <div className="strip">
    <span>{children}</span>
    <b>{end}</b>
  </div>
);

/** Three dots that stir while something is awaited. */
export const Stir = () => (
  <span className="table-stir" aria-hidden="true">
    <i />
    <i />
    <i />
  </span>
);

/** A quiet action that reads as a link. */
export const TextButton = (props: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button type="button" className="text-link" {...props} />
);

type Option<T> = { value: T; label: string };

interface Choice<T> {
  label: string;
  value: T;
  options: readonly Option<T>[];
  onChange: (value: T) => void;
}

/** Where the same width turns a dialog into a sheet. */
const SHEET = '(max-width: 600px)';
const EDGE = 8;

/**
 * Puts a floating list under its control, or over it when there is more room
 * there. `end` lines it up with the control's right edge. Beside a rail it stands to the right.
 */
function place(list: HTMLElement, control: HTMLElement, end = false) {
  const at = control.getBoundingClientRect();
  const wide = document.documentElement.clientWidth;
  const high = window.innerHeight;
  list.style.minWidth = `${Math.min(Math.max(at.width, 180), wide - 2 * EDGE)}px`;
  list.style.maxHeight = '';
  const { offsetWidth: w, offsetHeight: h } = list;
  if (end && inRail(control)) {
    const tall = Math.min(h, high - 2 * EDGE);
    list.style.maxHeight = `${tall}px`;
    list.style.left = `${at.right + EDGE}px`;
    list.style.top = `${Math.max(EDGE, Math.min(at.top, high - tall - EDGE))}px`;
    return;
  }
  const below = high - at.bottom - 2 * EDGE;
  const above = at.top - 2 * EDGE;
  const up = h > below && above > below;
  const room = Math.min(360, Math.max(120, up ? above : below));
  const tall = Math.min(h, room);
  // A value at the end of a row lines up with the list's right edge.
  const left =
    end || control.parentElement?.classList.contains('pick-row') ? at.right - w : at.left;
  list.style.maxHeight = `${room}px`;
  list.style.left = `${Math.max(EDGE, Math.min(left, wide - w - EDGE))}px`;
  list.style.top = `${Math.max(EDGE, Math.min(up ? at.top - EDGE - tall : at.bottom + EDGE, high - tall - EDGE))}px`;
  list.toggleAttribute('data-up', up);
}

/** Keeps a floating list beside its control while the page moves. */
function follow(list: HTMLElement, control: HTMLElement, end = false) {
  const move = (e?: Event) => {
    if (e?.target !== list) place(list, control, end);
  };
  move();
  addEventListener('scroll', move, true);
  addEventListener('resize', move);
  return () => {
    removeEventListener('scroll', move, true);
    removeEventListener('resize', move);
  };
}

/** Scrolls `box` just far enough to show `el`, without moving the page. */
function reveal(box: HTMLElement, el: HTMLElement, center = false) {
  const b = box.getBoundingClientRect();
  const r = el.getBoundingClientRect();
  if (center) box.scrollTop += r.top - b.top - (b.height - r.height) / 2;
  else if (r.top < b.top + 6) box.scrollTop -= b.top + 6 - r.top;
  else if (r.bottom > b.bottom - 6) box.scrollTop += r.bottom - b.bottom + 6;
}

/** The open list of a `Pick`. Focus stays on the list while keys move through it. */
function PickList<T extends string | number>({
  id,
  label,
  value,
  options,
  control,
  sheet,
  keys,
  onPick,
  onClose,
}: Omit<Choice<T>, 'onChange'> & {
  id: string;
  control: HTMLElement;
  sheet: boolean;
  /** True when opened from the keyboard. */
  keys: boolean;
  onPick: (value: T) => void;
  onClose: (refocus: boolean) => void;
}) {
  const ref = useLeave<HTMLDivElement>(!sheet);
  const [at, setAt] = useState(() =>
    Math.max(
      0,
      options.findIndex((o) => o.value === value),
    ),
  );
  const [lit, setLit] = useState(keys);
  const typed = useRef({ text: '', time: -Infinity });
  const now = Math.min(at, options.length - 1);
  const scroller = () => (sheet ? ref.current!.parentElement! : ref.current!);

  useLayoutEffect(() => {
    const list = ref.current!;
    const item = list.children[now] as HTMLElement;
    if (sheet) {
      // The dialog opens after this, and has no size before.
      queueMicrotask(() => list.isConnected && reveal(scroller(), item, true));
      return;
    }
    const stop = follow(list, control);
    reveal(list, item, true);
    list.focus({ preventScroll: true });
    return stop;
  }, []);

  const go = (i: number) => {
    const next = Math.max(0, Math.min(options.length - 1, i));
    setAt(next);
    setLit(true);
    reveal(scroller(), ref.current!.children[next] as HTMLElement);
  };
  const typing = () => performance.now() - typed.current.time < 700;
  const find = (key: string) => {
    const t = typed.current;
    t.text = (typing() ? t.text : '') + key.toLowerCase();
    t.time = performance.now();
    // Pressing one letter again steps through what starts with it.
    const same = [...t.text].every((c) => c === t.text[0]);
    const want = same ? t.text[0] : t.text;
    for (let n = 0; n < options.length; n++) {
      const i = (now + n + (same ? 1 : 0)) % options.length;
      if (options[i].label.toLowerCase().startsWith(want)) return go(i);
    }
  };
  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    switch (e.key) {
      case 'ArrowDown':
        go(now + 1);
        break;
      case 'ArrowUp':
        if (e.altKey) onPick(options[now].value);
        else go(now - 1);
        break;
      case 'Home':
        go(0);
        break;
      case 'End':
        go(options.length - 1);
        break;
      case 'PageDown':
        go(now + 8);
        break;
      case 'PageUp':
        go(now - 8);
        break;
      case 'Escape':
        onClose(true);
        break;
      case 'Tab':
        if (!sheet) onClose(true);
        return;
      case ' ': {
        const more = `${typed.current.text} `;
        if (typing() && options.some((o) => o.label.toLowerCase().startsWith(more))) find(' ');
        else onPick(options[now].value);
        break;
      }
      case 'Enter':
        onPick(options[now].value);
        break;
      default:
        if (e.key.length !== 1 || e.metaKey || e.ctrlKey || e.altKey) return;
        find(e.key);
    }
    e.preventDefault();
  };

  return (
    <div
      ref={ref}
      id={id}
      className="pick-list"
      role="listbox"
      tabIndex={-1}
      aria-label={label}
      aria-activedescendant={`${id}-${now}`}
      data-sheet={sheet || undefined}
      data-autofocus
      onKeyDown={onKeyDown}
      onBlur={(e) => {
        if (!sheet && e.relatedTarget !== control) onClose(false);
      }}
    >
      {options.map((o, i) => (
        // biome-ignore lint/a11y/useKeyWithClickEvents: The list takes the keys for its options.
        <div
          key={o.value}
          id={`${id}-${i}`}
          role="option"
          tabIndex={-1}
          aria-selected={o.value === value}
          data-value={o.value}
          data-lit={(lit && i === now) || undefined}
          onMouseDown={(e) => e.preventDefault()}
          onPointerMove={(e) => {
            if (e.pointerType !== 'mouse' || (lit && i === now)) return;
            setAt(i);
            setLit(true);
          }}
          onPointerLeave={(e) => e.pointerType === 'mouse' && setLit(false)}
          onClick={() => onPick(o.value)}
        >
          <span>{o.label}</span>
          {o.value === value && <Icon name="check" />}
        </div>
      ))}
    </div>
  );
}

/** Whether a floating list is open, and from which control. */
function useFloating() {
  const [open, setOpen] = useState<{ control: HTMLElement; sheet: boolean; keys: boolean } | null>(
    null,
  );
  const back = useRef<HTMLElement | null>(null);
  const show = (control: HTMLElement, keys: boolean) =>
    setOpen({ control, keys, sheet: matchMedia(SHEET).matches && !inRail(control) });
  const close = (refocus: boolean) => {
    setOpen(null);
    if (!open || !refocus) return;
    // A sheet holds on to focus until it is gone.
    if (open.sheet) back.current = open.control;
    else open.control.focus({ preventScroll: true });
  };
  useLayoutEffect(() => {
    if (open) return;
    back.current?.focus({ preventScroll: true });
    back.current = null;
  }, [open]);
  return { open, show, close };
}

/** Holds a floating list over the page, or in a sheet on phones. */
const Floating = ({
  control,
  sheet,
  title,
  onClose,
  children,
}: {
  control: HTMLElement;
  sheet: boolean;
  title: string;
  onClose: (refocus: boolean) => void;
  children: ReactNode;
}) =>
  createPortal(
    sheet ? (
      <Dialog title={title} onClose={() => onClose(true)}>
        {children}
      </Dialog>
    ) : (
      <>
        <div
          className="pick-away"
          aria-hidden="true"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onClose(true)}
        />
        {children}
      </>
    ),
    // Outside a modal dialog, nothing can be reached.
    control.closest('dialog') ?? document.body,
  );

/**
 * The current choice, which opens a list of the others: floating beside it,
 * or in a sheet on phones.
 */
export function Pick<T extends string | number>({
  label,
  value,
  options,
  onChange,
  describedBy,
  field,
}: Choice<T> & {
  describedBy?: string;
  /** Draws it as a bordered field. */
  field?: boolean;
}) {
  const id = useId();
  const ref = useRef<HTMLButtonElement>(null);
  const { open, show, close } = useFloating();
  useLayoutEffect(() =>
    menuAt(ref.current!, {
      labels: options.map((o) => o.label),
      choose: (i) => options[i].value !== value && onChange(options[i].value),
    }),
  );
  const list = open && options.length > 0 && (
    <PickList
      id={id}
      label={label}
      value={value}
      options={options}
      {...open}
      onClose={close}
      onPick={(v) => {
        close(true);
        if (v !== value) onChange(v);
      }}
    />
  );
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="pick"
        role="combobox"
        aria-label={label}
        aria-describedby={describedBy}
        aria-haspopup="listbox"
        aria-expanded={!!list}
        aria-controls={list ? id : undefined}
        data-value={value}
        data-field={field || undefined}
        disabled={!options.length}
        onClick={(e) => (list ? close(true) : show(e.currentTarget, e.detail === 0))}
        onKeyDown={(e) => {
          if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
          e.preventDefault();
          e.stopPropagation();
          show(e.currentTarget, true);
        }}
      >
        <b>{options.find((o) => o.value === value)?.label}</b>
        <Icon name="down" size={14} />
      </button>
      {list && (
        <Floating control={open.control} sheet={open.sheet} title={label} onClose={close}>
          {list}
        </Floating>
      )}
    </>
  );
}

/** A detail row whose value is a menu. */
export function SelectRow<T extends string | number>({
  hint,
  ...props
}: Choice<T> & {
  /** A line under the label. */
  hint?: string;
}) {
  const id = useId();
  return (
    // biome-ignore lint/a11y/noLabelWithoutControl: `Pick` holds the button.
    <label className="kv pick-row">
      <Label label={props.label} hint={hint} id={id} />
      <Pick {...props} describedBy={hint ? id : undefined} />
    </label>
  );
}

/** A detail row that takes a number between `min` and `max`. */
export function NumberRow({
  label,
  hint,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  hint?: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const id = useId();
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    const n = draft.trim() === '' ? value : Number(draft);
    const next = Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : value;
    setDraft(String(next));
    if (next !== value) onChange(next);
  };
  return (
    <label className="kv pick-row">
      <Label label={label} hint={hint} id={id} />
      <input
        className="pick-number"
        type="number"
        inputMode="decimal"
        aria-labelledby={hint ? `${id}l` : undefined}
        aria-describedby={hint ? id : undefined}
        min={min}
        max={max}
        step="any"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </label>
  );
}

/** Whether every option fits side by side on a phone. */
const roomy = (options: readonly Option<unknown>[]) =>
  options.length <= 6 && options.reduce((n, o) => n + Math.max(o.label.length, 2) + 3, 0) <= 40;

/**
 * A labelled choice that shows a few short options side by side and folds
 * others into a menu. With `about`, the options fill the width as pills that
 * speak for themselves, and the line under them explains the current one.
 */
export function ChoiceRow<T extends string | number>({
  about,
  ...props
}: Choice<T> & { about?: string }) {
  const { label, value, options, onChange } = props;
  const id = useId();
  if (!about && !roomy(options)) return <SelectRow {...props} />;
  const tabs = (
    <fieldset
      className="tabs"
      aria-label={label}
      aria-describedby={about ? id : undefined}
      data-segmented
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          data-value={o.value}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
  if (about)
    return (
      <div className="pills">
        {tabs}
        <p id={id} className="hint">
          {about}
        </p>
      </div>
    );
  return (
    <div className="kv choice-row">
      <span aria-hidden="true">{label}</span>
      {tabs}
    </div>
  );
}

/** Small toggles that wrap onto more lines. */
export function Chips<T extends string>({
  label,
  options,
  on,
  onToggle,
  full,
  title,
}: {
  label: string;
  options: readonly Option<T>[];
  on: (value: T) => boolean;
  onToggle: (value: T) => void;
  /** True when no more can be chosen. */
  full?: boolean;
  /** Shown above the chips. */
  title?: string;
}) {
  return (
    <fieldset className="chips" aria-label={label}>
      {title && <legend>{title}</legend>}
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={on(o.value)}
          disabled={full && !on(o.value)}
          onClick={() => onToggle(o.value)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * A labelled choice of any number of a few options. Choosing none, or every
 * one, means any, which an empty `value` stands for.
 */
export function ChipsRow<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly Option<T>[];
  value: readonly T[];
  onChange: (value: T[]) => void;
}) {
  const all: Option<T | ''>[] = [{ value: '', label: 'Any' }, ...options];
  return (
    <div className="kv choice-row">
      <span aria-hidden="true">{label}</span>
      <Chips<T | ''>
        label={label}
        options={all}
        on={(v) => (v === '' ? !value.length : value.includes(v))}
        onToggle={(v) => {
          if (v === '') return onChange([]);
          const next = options.map((o) => o.value).filter((o) => (o === v) !== value.includes(o));
          onChange(next.length === options.length ? [] : next);
        }}
      />
    </div>
  );
}

/** Links shaped like chips, each leading to a list of its own. `quiet` draws them as plain text. */
export function ChipLinks({
  label,
  links,
  quiet,
  lead,
  replay,
}: {
  label: string;
  replay?: Replay;
  links: readonly { to: string; label: string; count?: number }[];
  quiet?: boolean;
  /** A few words before the links. */
  lead?: string;
}) {
  if (!links.length) return null;
  return (
    <nav className={quiet ? 'links' : 'chips chip-links'} aria-label={label} data-replay={replay}>
      {lead && <span aria-hidden="true">{lead}</span>}
      {links.map((l) => (
        <Link key={l.to} to={l.to} className={quiet ? 'text-link' : undefined}>
          {l.label}
          {l.count !== undefined ? (
            <small>{l.count}</small>
          ) : (
            !quiet && <Icon name="next" size={12} />
          )}
        </Link>
      ))}
    </nav>
  );
}

/** The entries of a record of labels as options. */
export const optionsOf = <T extends string>(names: Record<T, string>, only?: readonly T[]) =>
  (only ?? (Object.keys(names) as T[])).map((value) => ({ value, label: names[value] }));

/** Unfolds less common choices at the end of a form. */
export const More = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => (
  <Button kind="quiet" className="options-more" aria-expanded={false} onClick={onClick}>
    {children}
    <Icon name="down" size={14} />
  </Button>
);

/**
 * A choice between a few large options, each with a line about it. For the
 * choice that shapes the rest of a form. Without `onChange` it only shows them.
 */
export const Cards = <T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; label: string; about: string; icon?: IconName }[];
  onChange?: (value: T) => void;
}) => (
  <fieldset className="cards" aria-label={label}>
    {options.map((o) => {
      const on = o.value === value;
      const body = (
        <>
          {o.icon && <Icon name={o.icon} size={20} />}
          <b>{o.label}</b> <small>{o.about}</small>
        </>
      );
      return onChange ? (
        <button key={o.value} type="button" aria-pressed={on} onClick={() => onChange(o.value)}>
          {body}
          <span className="cards-mark" aria-hidden="true">
            {on && <Icon name="check" size={12} />}
          </span>
        </button>
      ) : (
        <div key={o.value}>{body}</div>
      );
    })}
  </fieldset>
);

/** A detail row with an on/off switch. */
export function SwitchRow({
  label,
  hint,
  on,
  disabled,
  onChange,
  describedBy,
}: {
  label: string;
  /** A line under the label. */
  hint?: string;
  on: boolean;
  disabled?: boolean;
  onChange: (on: boolean) => void;
  describedBy?: string;
}) {
  const id = useId();
  return (
    <label className="kv pick-row">
      <Label label={label} hint={hint} id={id} />
      <input
        className="switch"
        type="checkbox"
        role="switch"
        aria-checked={on}
        aria-labelledby={hint ? `${id}l` : undefined}
        aria-describedby={describedBy ?? (hint ? id : undefined)}
        checked={on}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
    </label>
  );
}

interface TabsProps<T extends string> {
  label: string;
  tabs: readonly { id: T; label: string; icon?: IconName }[];
  value: T;
  onChange: (id: T) => void;
  /** Draws the tabs as one joined control. `fill` shares the full width among them. */
  segmented?: boolean | 'fill';
  /** Draws the tabs as separate chips. */
  chips?: boolean;
}

function TabRow<T extends string>({
  label,
  tabs,
  value,
  onChange,
  segmented,
  chips,
  scroll,
}: TabsProps<T> & { scroll?: boolean }) {
  const row = useRef<HTMLFieldSetElement>(null);
  // Marks each edge of a row with more tabs past it.
  const edge = () => {
    const el = row.current;
    if (!scroll || !el) return;
    el.toggleAttribute('data-before', el.scrollLeft > 2);
    el.toggleAttribute('data-more', el.scrollLeft + el.clientWidth < el.scrollWidth - 2);
  };
  useEffect(() => {
    if (!scroll) return;
    const o = new ResizeObserver(edge);
    o.observe(row.current!);
    return () => o.disconnect();
  }, [scroll, tabs.length]);
  useEffect(() => {
    const el = row.current;
    const at = el?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (!scroll || !el || !at) return;
    const box = el.getBoundingClientRect();
    const tab = at.getBoundingClientRect();
    if (tab.left < box.left || tab.right > box.right)
      el.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [scroll, value]);
  return (
    <fieldset
      ref={row}
      className={chips ? 'tabs chips' : 'tabs'}
      aria-label={label}
      data-scroll={scroll || undefined}
      data-segmented={segmented || undefined}
      data-fill={segmented === 'fill' || undefined}
      onScroll={scroll ? edge : undefined}
    >
      {tabs.map((t) => (
        <button
          key={t.id}
          type="button"
          aria-pressed={t.id === value}
          onClick={() => onChange(t.id)}
        >
          {t.icon && <Icon name={t.icon} />}
          {t.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Tabs that become a menu when they don't fit on one line. */
function FittedTabs<T extends string>(props: TabsProps<T>) {
  const box = useRef<HTMLDivElement>(null);
  const [need, setNeed] = useState(0);
  const [room, setRoom] = useState(0);
  const key = props.tabs.map((t) => t.label).join('\n');
  const [seen, setSeen] = useState(key);
  if (seen !== key) {
    setSeen(key);
    setNeed(0);
  }
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => {
      if (!el.clientWidth) return;
      setRoom(el.getBoundingClientRect().width);
      const tabs = el.querySelectorAll('.tabs button');
      // WebKit ignores `max-content` on a fieldset, so measure the buttons.
      if (tabs.length)
        setNeed(
          tabs[tabs.length - 1].getBoundingClientRect().right -
            tabs[0].getBoundingClientRect().left,
        );
    };
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    for (const t of el.querySelectorAll('.tabs button')) o.observe(t);
    return () => o.disconnect();
  }, [key, need > room]);
  return (
    <div className="tabs-fit" ref={box}>
      {need > room ? (
        <Pick
          label={props.label}
          value={props.value}
          options={props.tabs.map((t) => ({ value: t.id, label: t.label }))}
          onChange={props.onChange}
        />
      ) : (
        <TabRow {...props} />
      )}
    </div>
  );
}

/**
 * Switches between a few views. `fit` folds them into a menu when they are too
 * wide, and `scroll` lets them slide sideways.
 */
export function Tabs<T extends string>({
  fit,
  scroll,
  ...props
}: TabsProps<T> & { fit?: boolean; scroll?: boolean }) {
  return fit ? <FittedTabs {...props} /> : <TabRow {...props} scroll={scroll} />;
}

export interface ModeOption<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  /** A few words under the label. */
  hint?: string;
  /** Fills the bar's marker with ink while this mode is chosen. */
  strong?: boolean;
}

/**
 * A full-width bar that swaps between a few ways of doing one thing, each with
 * its icon. The marker slides to the chosen mode and can be dragged there.
 */
export function ModeBar<T extends string>({
  label,
  modes,
  value,
  onChange,
  replay,
}: {
  label: string;
  modes: readonly ModeOption<T>[];
  value: T;
  onChange: (id: T) => void;
  replay?: Replay;
}) {
  const id = useId();
  const bar = useRef<HTMLFieldSetElement>(null);
  const from = useRef<{ x: number; moved: boolean } | null>(null);
  const dragged = useRef(false);
  const [held, setHeld] = useState<number | null>(null);
  const at = Math.max(
    0,
    modes.findIndex((m) => m.id === value),
  );
  const shown = modes[held === null ? at : Math.round(held)];
  const choose = (i: number) => {
    if (modes[i] && modes[i].id !== value) onChange(modes[i].id);
  };
  /** Where along the modes a pointer is. */
  const place = (e: PointerEvent) => {
    const r = bar.current!.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * modes.length - 0.5;
    return Math.min(modes.length - 1, Math.max(0, x));
  };
  const drop = () => {
    from.current = null;
    setHeld(null);
  };
  const face = (m: ModeOption<T>, i: number, named: boolean) => (
    <>
      <span className="mode-icon">
        <Icon name={m.icon} size={17} />
      </span>
      <span className="mode-text">
        <b id={named ? `${id}l${i}` : undefined}>{m.label}</b>
        {m.hint && <small id={named ? `${id}h${i}` : undefined}>{m.hint}</small>}
      </span>
    </>
  );
  return (
    <fieldset
      ref={bar}
      className="mode-bar unselectable"
      data-replay={replay}
      aria-label={label}
      data-strong={shown?.strong || undefined}
      data-held={held !== null || undefined}
      style={{ '--modes': modes.length, '--at': held ?? at } as CSSProperties}
      onPointerDown={(e) => {
        dragged.current = false;
        from.current = e.button === 0 ? { x: e.clientX, moved: false } : null;
      }}
      onPointerMove={(e) => {
        const f = from.current;
        if (!f) return;
        if (!f.moved) {
          if (Math.abs(e.clientX - f.x) < 8) return;
          f.moved = true;
          dragged.current = true;
          bar.current!.setPointerCapture(e.pointerId);
        }
        setHeld(place(e));
      }}
      onPointerUp={(e) => {
        if (from.current?.moved) choose(Math.round(place(e)));
        drop();
      }}
      onPointerCancel={drop}
      onPointerLeave={() => {
        if (!from.current?.moved) drop();
      }}
    >
      {modes.map((m, i) => (
        <button
          key={m.id}
          type="button"
          data-value={m.id}
          aria-pressed={m.id === value}
          aria-labelledby={`${id}l${i}`}
          aria-describedby={m.hint ? `${id}h${i}` : undefined}
          onClick={(e) => {
            // The click that ends a drag has already been answered.
            if (dragged.current && e.detail > 0) return;
            choose(i);
          }}
        >
          {face(m, i, true)}
        </button>
      ))}
      {/* The same faces in the marker's colors, seen only through the marker. */}
      <span className="mode-mark" aria-hidden="true">
        {modes.map((m, i) => (
          <span key={m.id}>{face(m, i, false)}</span>
        ))}
      </span>
    </fieldset>
  );
}

export function CopyField({
  label,
  value,
  multiline,
  primary,
  share,
  onSent,
}: {
  label: string;
  value: string;
  multiline?: boolean;
  primary?: boolean;
  /**
   * Makes this a link to pass on, joined to its button and named only for
   * screen readers. On touch screens, the system's share sheet comes first.
   */
  share?: Omit<Shared, 'url'> & { label: string };
  /** Called once it was sent or copied. */
  onSent?: (how: 'sent' | 'copied') => void;
}) {
  const native = !!share && host.sheet();
  const [copied, setCopied] = useState(false);
  const ref = useRef<HTMLInputElement & HTMLTextAreaElement>(null);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(t);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      ref.current?.focus();
      ref.current?.select();
      return;
    }
    if (share) toldShared({ ...share, url: value }, 'copied');
    onSent?.('copied');
  };
  const props = {
    ref,
    readOnly: true,
    value,
    'aria-label': label,
    onFocus: (e: { target: HTMLInputElement | HTMLTextAreaElement }) => e.target.select(),
  };
  const field = (
    <div
      className="field copy-field"
      data-multiline={multiline || undefined}
      data-link={share ? true : undefined}
    >
      {!share && <span>{label}</span>}
      <div>
        {share && <Icon name="link" />}
        {multiline ? <textarea rows={4} {...props} /> : <input {...props} />}
        <Button kind={primary && !native ? 'primary' : 'secondary'} onClick={copy}>
          <Icon name={copied ? 'check' : 'copy'} />
          <span aria-live="polite">{copied ? 'Copied' : share ? 'Copy link' : 'Copy'}</span>
        </Button>
      </div>
    </div>
  );
  if (!native) return field;
  return (
    <div className="share-field">
      <Button
        kind={primary ? 'primary' : 'secondary'}
        onClick={async () => {
          const { label: _, ...what } = share;
          const how = await host.share({ ...what, url: value });
          if (how === 'copied') setCopied(true);
          if (how === 'failed') ref.current?.select();
          if (how === 'sent' || how === 'copied') onSent?.(how);
        }}
      >
        <Icon name="share" />
        {share.label}
      </Button>
      {field}
    </div>
  );
}

/**
 * The one modal layer, a sheet from the bottom on phones. Mount it to open it.
 * The title stays in view while long content scrolls.
 */
export function Dialog({
  title,
  onClose,
  footer,
  replay = 'hide',
  children,
}: {
  /** What the dialog is for, without repeating the name of the page beneath. */
  title: string;
  /** Recordings mask dialogs unless told otherwise. */
  replay?: Replay;
  onClose: () => void;
  /** Actions kept in view below the content. */
  footer?: ReactNode;
  children: ReactNode;
}) {
  const ref = useLeave<HTMLDialogElement>();
  const body = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    modals.push(d);
    tellModals();
    // Content is read from the top, and keys scroll it from here.
    const first = body.current!.querySelector<HTMLElement>('[data-autofocus]') ?? body.current!;
    first.focus({ preventScroll: true });
    return () => {
      modals.splice(modals.indexOf(d), 1);
      tellModals();
      d.close();
    };
  }, []);
  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: Escape closes a modal dialog natively.
    <dialog
      ref={ref}
      className="dialog"
      data-replay={replay}
      aria-labelledby={id}
      onCancel={(e) => {
        e.preventDefault();
        // A dialog opened from inside another closes alone.
        e.stopPropagation();
        onClose();
      }}
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="dialog-head">
        <h2 id={id}>{title}</h2>
        <Button kind="quiet" className="bar-btn" aria-label="Close" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      <BarLook value={null}>
        <div ref={body} className="dialog-body" tabIndex={-1}>
          {children}
        </div>
        {footer && <div className="dialog-foot">{footer}</div>}
      </BarLook>
    </dialog>
  );
}

/** What `Ask` asks. */
export interface Question {
  title: string;
  /** What will happen. */
  says: string;
  keep: string;
  go: string;
}

/** Asks before doing something that can't be taken back. */
export function Ask({
  title,
  says,
  keep,
  go,
  onGo,
  onClose,
}: Question & { onGo: () => void; onClose: () => void }) {
  return (
    <Dialog title={title} onClose={onClose}>
      <p className="ask-says">{says}</p>
      <div className="actions ask-actions">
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

/** A field that narrows a list as the person types. */
export function SearchField({
  label,
  value,
  onChange,
  ...rest
}: Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange'> & {
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="search">
      <Icon name="search" />
      <input
        type="search"
        aria-label={label}
        placeholder={label}
        maxLength={80}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
    </div>
  );
}

/** Loads a component on first use, so it stays out of the main bundle. */
export function later<P extends object>(
  load: () => Promise<ComponentType<P>>,
  fallback: ReactNode = <Spinner />,
) {
  return deferred(load, fallback);
}
