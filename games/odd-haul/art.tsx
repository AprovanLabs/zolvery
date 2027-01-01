import type { ReactNode } from 'react';
import * as Y from './yard';

const line = (d: string, w = 7) => <path d={d} className="oh-line" strokeWidth={w} />;
const turn = (d: number, g: ReactNode) => <g transform={`rotate(${d * 90} 50 50)`}>{g}</g>;
const tile = (cls: string) => <rect x="3" y="3" width="94" height="94" rx="14" className={cls} />;

const DIRS = ['up', 'right', 'down', 'left'];

export function floorName(f: number, open: boolean): string {
  if (f >= Y.BELT && f < Y.BELT + 4) return `belt going ${DIRS[f - Y.BELT]}`;
  if (f >= Y.FAN && f < Y.FAN + 4) return `fan blowing ${DIRS[f - Y.FAN]}`;
  return (
    {
      [Y.FLOOR]: 'floor',
      [Y.WALL]: 'wall',
      [Y.TARGET]: 'target',
      [Y.ICE]: 'ice',
      [Y.PIT]: 'pit',
      [Y.PORTAL]: 'portal',
      [Y.PLATE]: 'button',
      [Y.GATE]: open ? 'open gate' : 'closed gate',
      [Y.LEVER]: 'lever',
      [Y.DOOR]: open ? 'open door' : 'closed door',
      [Y.KEY]: 'key',
      [Y.LOCK]: 'lock',
      [Y.CRACK]: 'cracked floor',
      [Y.SPRING]: 'spring',
      [Y.CHUTE]: 'chute',
      [Y.SPINNER]: 'spinner',
      [Y.FILLED]: 'filled pit',
    }[f] ?? 'floor'
  );
}

function floorArt(f: number, open: boolean): ReactNode {
  if (f >= Y.BELT && f < Y.BELT + 4)
    return (
      <>
        {tile('oh-soft')}
        {turn(f - Y.BELT, line('M28 46 50 26l22 20M28 74l22-20 22 20', 8))}
      </>
    );
  if (f >= Y.FAN && f < Y.FAN + 4)
    return turn(
      f - Y.FAN,
      <>
        <rect x="8" y="34" width="84" height="58" rx="12" className="oh-ink" />
        <path d="M50 80V48M36 60l14-14 14 14" className="oh-white-line" strokeWidth="8" />
        {line('M26 24V10M50 24V6M74 24V10', 7)}
      </>,
    );
  switch (f) {
    case Y.TARGET:
      return (
        <>
          <rect x="20" y="20" width="60" height="60" rx="12" className="oh-goal" />
          <circle cx="50" cy="50" r="9" className="oh-deep" />
        </>
      );
    case Y.ICE:
      return (
        <>
          <rect width="100" height="100" className="oh-ice" />
          <path
            d="M22 44 44 22M30 62l32-32M56 78l22-22"
            className="oh-white-line"
            strokeWidth="7"
          />
        </>
      );
    case Y.PIT:
      return (
        <>
          <rect x="10" y="10" width="80" height="80" rx="22" className="oh-ink" />
          <path d="M28 62h44M36 74h28" className="oh-grey-line" strokeWidth="6" />
        </>
      );
    case Y.FILLED:
      return (
        <>
          <rect x="12" y="12" width="76" height="76" rx="18" className="oh-used" />
          {line('M32 50h36M50 32v36', 5)}
        </>
      );
    case Y.PORTAL:
      return (
        <>
          <circle cx="50" cy="50" r="38" className="oh-ring" />
          {line('M50 50c6-6 14 2 8 10-10 12-28 2-26-14 2-20 30-26 42-8', 7)}
        </>
      );
    case Y.PLATE:
      return (
        <>
          <circle cx="50" cy="50" r="36" className="oh-paper" />
          <circle cx="50" cy="50" r={open ? 26 : 20} className={open ? 'oh-ink' : 'oh-fill'} />
        </>
      );
    case Y.GATE:
      return open ? (
        <rect x="12" y="12" width="76" height="76" rx="10" className="oh-dash" />
      ) : (
        <>
          <rect x="10" y="10" width="80" height="80" rx="10" className="oh-paper" />
          {line('M30 12v76M50 12v76M70 12v76', 8)}
        </>
      );
    case Y.LEVER:
      return (
        <>
          {line(open ? 'M50 74 72 30' : 'M50 74 28 30', 9)}
          <circle cx={open ? 72 : 28} cy="28" r="14" className="oh-fill" />
          <rect x="22" y="68" width="56" height="18" rx="8" className="oh-ink" />
        </>
      );
    case Y.DOOR:
      return open ? (
        line('M14 14v72M86 14v72', 10)
      ) : (
        <>
          <rect x="10" y="10" width="80" height="80" rx="10" className="oh-fill" />
          {line('M14 14l72 72M86 14 14 86', 7)}
        </>
      );
    case Y.KEY:
      return (
        <>
          {line('M46 54 80 20M66 34l12 12M76 24l10 10', 10)}
          <circle cx="34" cy="66" r="17" className="oh-fill" />
        </>
      );
    case Y.LOCK:
      return (
        <>
          <rect x="10" y="10" width="80" height="80" rx="12" className="oh-fill" />
          <circle cx="50" cy="42" r="13" className="oh-ink" />
          <path d="M43 48h14l5 26H38z" className="oh-ink" />
        </>
      );
    case Y.CRACK:
      return (
        <>
          {tile('oh-soft')}
          {line('M18 16l22 26-8 16 26 10 6 18M40 42l22-6 18-18M58 68l24-8', 6)}
        </>
      );
    case Y.SPRING:
      return (
        <>
          {tile('oh-soft')}
          {line('M26 22h48M26 78h48M32 22l36 14-36 14 36 14-36 14', 7)}
        </>
      );
    case Y.CHUTE:
      return (
        <>
          <rect x="6" y="6" width="88" height="88" rx="14" className="oh-ink" />
          <rect x="26" y="26" width="48" height="48" rx="8" className="oh-used" />
          <rect x="39" y="39" width="22" height="22" rx="4" className="oh-line" strokeWidth="5" />
        </>
      );
    case Y.SPINNER:
      return (
        <>
          {tile('oh-soft')}
          {line('M26 56a24 24 0 1 1 24 20M60 64 48 76l12 12', 9)}
        </>
      );
  }
  return null;
}

export function Floor({ f, open = false }: { f: number; open?: boolean }) {
  const art = floorArt(f, open);
  return art ? (
    <svg className="oh-floor" viewBox="0 0 100 100" aria-hidden="true">
      {art}
    </svg>
  ) : null;
}

export const Wind = ({ d }: { d: number }) => (
  <svg className="oh-floor" viewBox="0 0 100 100" aria-hidden="true">
    {turn(d, <path d="M32 16v26M32 62v22M68 22v20M68 60v26" className="oh-wind" />)}
  </svg>
);

export const NAMES = [
  'you',
  'block',
  'roller',
  'sticky block',
  'twin',
  'swap block',
  'seesaw',
  'hopper',
  'magnet',
  'blaster',
  'shy block',
  'copycat',
];

const glyph = (kind: number): ReactNode =>
  ({
    [Y.BLOCK]: (
      <rect x="36" y="36" width="28" height="28" rx="5" className="oh-line" strokeWidth="6" />
    ),
    [Y.ROLLER]: (
      <>
        <circle cx="50" cy="50" r="13" className="oh-ink" />
        {line('M50 24v4M50 72v4M24 50h4M72 50h4', 8)}
      </>
    ),
    [Y.GLUE]: (
      <path d="M50 26c10 14 18 22 18 32a18 18 0 0 1-36 0c0-10 8-18 18-32z" className="oh-ink" />
    ),
    [Y.TWIN]: (
      <>
        <rect x="26" y="26" width="26" height="26" rx="6" className="oh-ink" />
        <rect x="50" y="50" width="22" height="22" rx="5" className="oh-line" strokeWidth="7" />
      </>
    ),
    [Y.SWAP]: line('M28 40h42M58 28l12 12-12 12M72 62H30M42 50 30 62l12 12', 7),
    [Y.SEESAW]: line('M38 70V30M28 40l10-10 10 10M62 30v40M52 60l10 10 10-10', 7),
    [Y.HOPPER]: (
      <>
        {line('M28 64c0-40 44-40 44-4M60 50l12 12 10-12', 7)}
        <circle cx="50" cy="68" r="6" className="oh-ink" />
      </>
    ),
    [Y.MAGNET]: (
      <>
        {line('M34 30v22a16 16 0 0 0 32 0V30', 13)}
        <path d="M27 26h14v10H27zM59 26h14v10H59z" className="oh-white" />
      </>
    ),
    [Y.BOMB]: (
      <path
        d="m50 22 7 15 16-7-7 16 14 6-15 5 5 17-15-9-5 13-6-13-15 9 5-17-15-5 14-6-7-16 16 7z"
        className="oh-ink"
      />
    ),
    [Y.SHY]: (
      <>
        {line('M30 44q8 8 16 0M54 44q8 8 16 0M42 64h16', 6)}
        <circle cx="32" cy="60" r="6" className="oh-white" />
        <circle cx="68" cy="60" r="6" className="oh-white" />
      </>
    ),
    [Y.PUPPET]: (
      <>
        <circle cx="50" cy="50" r="22" className="oh-ink" />
        <circle cx="42" cy="47" r="5" className="oh-white" />
        <circle cx="58" cy="47" r="5" className="oh-white" />
      </>
    ),
  })[kind];

export function Piece({
  kind,
  id,
  home,
  face = 2,
}: {
  kind: number;
  id?: number;
  home?: boolean;
  face?: number;
}) {
  const dx = [0, 7, 0, -7][face];
  const dy = [-7, 0, 4, 0][face];
  return (
    <svg
      className="oh-piece"
      viewBox="0 0 100 100"
      aria-hidden="true"
      data-piece={id === undefined ? undefined : `p${id}`}
      data-home={home || undefined}
    >
      {kind === Y.WALKER ? (
        <>
          <circle cx="50" cy="50" r="36" className="oh-ink" />
          <circle cx={39 + dx} cy={47 + dy} r="7.5" className="oh-white" />
          <circle cx={61 + dx} cy={47 + dy} r="7.5" className="oh-white" />
        </>
      ) : (
        <>
          {kind === Y.ROLLER ? (
            <circle cx="50" cy="50" r="39" className="oh-body" />
          ) : (
            <rect x="12" y="12" width="76" height="76" rx="16" className="oh-body" />
          )}
          {glyph(kind)}
          {home && (
            <>
              <circle cx="80" cy="20" r="16" className="oh-ink" />
              <path d="m72 20 6 6 10-12" className="oh-white-line" strokeWidth="6" />
            </>
          )}
        </>
      )}
    </svg>
  );
}

const F = (f: number) => <Floor f={f} />;
const B = (kind: number) => <Piece kind={kind} />;

const plow = () => (
  <svg className="oh-piece" viewBox="0 0 100 100" aria-hidden="true">
    <rect x="8" y="34" width="34" height="34" rx="7" className="oh-body" />
    <rect x="48" y="34" width="34" height="34" rx="7" className="oh-body" />
    {line('M14 84h70M72 74l12 10-12 10', 7)}
  </svg>
);
const echo = () => (
  <svg className="oh-piece" viewBox="0 0 100 100" aria-hidden="true">
    <circle cx="30" cy="62" r="24" className="oh-ink" />
    <circle cx="70" cy="36" r="24" className="oh-ink" />
    <circle cx="23" cy="62" r="5" className="oh-white" />
    <circle cx="37" cy="62" r="5" className="oh-white" />
    <circle cx="63" cy="36" r="5" className="oh-white" />
    <circle cx="77" cy="36" r="5" className="oh-white" />
  </svg>
);

/** What each trick is called, how it looks, and what it does. */
export const guideFor = (t: Y.Trick): { name: string; says: string; icons: ReactNode[] } =>
  ({
    ice: { name: 'Ice', says: 'Everything slides across it until stopped.', icons: [F(Y.ICE)] },
    pit: { name: 'Pit', says: 'Push a block in to fill it and walk over.', icons: [F(Y.PIT)] },
    portal: { name: 'Portals', says: 'Enter one and come out of the other.', icons: [F(Y.PORTAL)] },
    belt: { name: 'Belt', says: 'Carries anything along its arrows.', icons: [F(Y.BELT + 1)] },
    fan: { name: 'Fan', says: 'Blows the first block in line away.', icons: [F(Y.FAN + 1)] },
    plate: {
      name: 'Button',
      says: 'Gates stay open while something holds it down.',
      icons: [F(Y.PLATE), F(Y.GATE)],
    },
    lever: {
      name: 'Lever',
      says: 'Touch it to open or shut the doors.',
      icons: [F(Y.LEVER), F(Y.DOOR)],
    },
    key: { name: 'Key', says: 'Pick it up to open one lock.', icons: [F(Y.KEY), F(Y.LOCK)] },
    crack: { name: 'Cracks', says: 'Become a pit once anything leaves them.', icons: [F(Y.CRACK)] },
    spring: {
      name: 'Spring',
      says: 'Launches anything two squares ahead, even over walls.',
      icons: [F(Y.SPRING)],
    },
    chute: { name: 'Chute', says: 'Only blocks fit through.', icons: [F(Y.CHUTE)] },
    spinner: {
      name: 'Spinner',
      says: 'Sends anything off a quarter turn clockwise.',
      icons: [F(Y.SPINNER)],
    },
    roller: {
      name: 'Roller',
      says: 'Keeps rolling until something stops it.',
      icons: [B(Y.ROLLER)],
    },
    glue: { name: 'Sticky', says: 'Follows you when you walk away.', icons: [B(Y.GLUE)] },
    twins: { name: 'Twins', says: 'Push one and the other moves too.', icons: [B(Y.TWIN)] },
    swap: { name: 'Swap', says: 'Walk into it to trade places.', icons: [B(Y.SWAP)] },
    seesaw: {
      name: 'Seesaw',
      says: 'Push one and the other goes the opposite way.',
      icons: [B(Y.SEESAW)],
    },
    hopper: {
      name: 'Hopper',
      says: 'Jumps two squares when pushed, even over walls.',
      icons: [B(Y.HOPPER)],
    },
    puppet: { name: 'Copycat', says: 'Copies every step you take.', icons: [B(Y.PUPPET)] },
    magnet: { name: 'Magnet', says: 'Pulls in any block lined up with it.', icons: [B(Y.MAGNET)] },
    bomb: {
      name: 'Blaster',
      says: 'Shove it into a wall to clear the walls around it.',
      icons: [B(Y.BOMB)],
    },
    shy: { name: 'Shy', says: 'Backs off a square when you line up with it.', icons: [B(Y.SHY)] },
    echo: { name: 'Double', says: 'You steer two walkers at once.', icons: [echo()] },
    plow: { name: 'Plow', says: 'You can push a whole row of blocks.', icons: [plow()] },
  })[t];
