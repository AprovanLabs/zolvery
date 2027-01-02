import {
  type KeyboardEvent,
  type PointerEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { type NewPicture, type OwnPicture, offered } from 'zolvery/platform';
import { useAction } from '../app/actions';
import { api, useApi, useSession } from '../app/api';
import { useGate } from '../app/entitlements';
import { setPicture } from '../app/pictures';
import { Slot } from '../app/registry';
import { Button, Dialog, Problem, TextButton } from '../app/ui';
import { type Crop, centered, clamp, draw, encode, MOST_ZOOM, open, sideOf } from './crop';

const VIEW = 560;
const KEYS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

function Cropper({
  source,
  onSave,
  onClose,
}: {
  source: HTMLCanvasElement;
  onSave: (image: string) => Promise<void>;
  onClose: () => void;
}) {
  const view = useRef<HTMLCanvasElement>(null);
  const [crop, setCrop] = useState(() => centered(source));
  const act = useAction();
  const held = useRef(new Map<number, { x: number; y: number }>());

  useLayoutEffect(() => draw(source, crop, view.current!), [source, crop]);

  /** Moves the picture by a share of the view, and scales it. */
  const move = (dx: number, dy: number, scale = 1) =>
    setCrop((c): Crop => {
      const side = sideOf(source, c.zoom);
      return clamp(source, { x: c.x - dx * side, y: c.y - dy * side, zoom: c.zoom * scale });
    });
  const zoomTo = (zoom: number) => setCrop((c) => clamp(source, { ...c, zoom }));

  useEffect(() => {
    const el = view.current!;
    // React's wheel listener is passive and can't keep the dialog from scrolling.
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      move(0, 0, Math.exp(-e.deltaY / 500));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [source]);

  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    held.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const drag = (e: PointerEvent<HTMLCanvasElement>) => {
    const was = held.current.get(e.pointerId);
    if (!was) return;
    const now = { x: e.clientX, y: e.clientY };
    const width = e.currentTarget.clientWidth || 1;
    const other = [...held.current].find(([id]) => id !== e.pointerId)?.[1];
    held.current.set(e.pointerId, now);
    if (!other) return move((now.x - was.x) / width, (now.y - was.y) / width);
    const far = (p: typeof now) => Math.hypot(p.x - other.x, p.y - other.y) || 1;
    move((now.x - was.x) / 2 / width, (now.y - was.y) / 2 / width, far(now) / far(was));
  };
  const up = (e: PointerEvent) => void held.current.delete(e.pointerId);
  const key = (e: KeyboardEvent) => {
    const step = KEYS[e.key];
    if (step) move(step[0] * 0.05, step[1] * 0.05);
    else if (e.key === '+' || e.key === '=') move(0, 0, 1.15);
    else if (e.key === '-') move(0, 0, 1 / 1.15);
    else return;
    e.preventDefault();
  };

  return (
    <Dialog
      title="Crop your picture"
      onClose={onClose}
      footer={
        <>
          <Button kind="quiet" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="primary"
            disabled={act.busy}
            onClick={() => act.run(() => onSave(encode(source, crop)))}
          >
            {act.busy ? 'Saving…' : 'Save picture'}
          </Button>
        </>
      }
    >
      <div className="pic-crop">
        <canvas
          ref={view}
          width={VIEW}
          height={VIEW}
          tabIndex={0}
          aria-label="Picture position. Arrow keys move it, plus and minus zoom."
          onPointerDown={down}
          onPointerMove={drag}
          onPointerUp={up}
          onPointerCancel={up}
          onKeyDown={key}
        />
      </div>
      <label className="pic-zoom">
        Zoom
        <input
          type="range"
          min={1}
          max={MOST_ZOOM}
          step={0.01}
          value={crop.zoom}
          onChange={(e) => zoomTo(Number(e.target.value))}
        />
      </label>
      <p className="hint pic-hint">
        Drag to move your picture. Anyone can see it on your profile and at tables.
      </p>
      <Problem>{act.error}</Problem>
    </Dialog>
  );
}

export function Editor() {
  const { actor } = useSession();
  const me = actor.id!;
  const loaded = useApi<OwnPicture>('/account/picture');
  const [changed, setChanged] = useState<OwnPicture>();
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [asking, setAsking] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const act = useAction();
  const now = changed ?? (loaded.status === 'ready' ? loaded.data : undefined);
  const gate = useGate('account.photo');
  const may = offered(actor, 'account.picture', { ownerId: me }) && gate.shown;

  const take = (next: OwnPicture) => {
    setChanged(next);
    setPicture(me, next.picture);
  };
  const remove = async () => {
    take(await api<OwnPicture>('/account/picture/remove', {}));
    setAsking(false);
  };

  if (loaded.status === 'error')
    return may ? (
      <p className="hint pic-editor">
        Your picture settings didn't load. <TextButton onClick={loaded.retry}>Try again</TextButton>
      </p>
    ) : null;
  if (!now) return may ? <div className="pic-editor pic-wait" /> : null;
  if (now.removed)
    return (
      <p className="problem pic-editor">
        A moderator removed your profile picture. You can't add another for now.
      </p>
    );
  if (!may && !now.picture) return null;

  return (
    <div className="pic-editor">
      <input
        ref={picker}
        type="file"
        accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
        hidden
        aria-label="Choose a picture"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) act.run(async () => setSource(await open(file)));
        }}
      />
      <div className="actions">
        {may && (
          <Button
            disabled={act.busy}
            onClick={() => (gate.locked ? gate.ask() : picker.current?.click())}
          >
            {now.picture ? 'Change picture' : 'Add picture'}
          </Button>
        )}
        {now.picture && (
          <Button
            kind="quiet"
            disabled={act.busy}
            onClick={() => {
              act.setError(null);
              setAsking(true);
            }}
          >
            Remove picture
          </Button>
        )}
      </div>
      {gate.offer && <Slot name="upgrade" props={gate.offer} />}
      {!asking && <Problem>{act.error}</Problem>}
      {source && (
        <Cropper
          source={source}
          onClose={() => setSource(null)}
          onSave={async (image) => {
            take(await api<OwnPicture>('/account/picture', { image } satisfies NewPicture));
            setSource(null);
          }}
        />
      )}
      {asking && (
        <Dialog
          title="Remove your picture?"
          onClose={() => {
            act.setError(null);
            setAsking(false);
          }}
        >
          <p className="muted">Your initial will show in its place.</p>
          <Problem>{act.error}</Problem>
          <div className="actions">
            <Button kind="primary" disabled={act.busy} onClick={() => act.run(remove)}>
              Remove
            </Button>
            <Button
              kind="quiet"
              onClick={() => {
                act.setError(null);
                setAsking(false);
              }}
            >
              Keep picture
            </Button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
