import { Icon } from './icons';
import { setSound, useSoundOn } from './sound';
import { BarButton } from './ui';

/** Turns sound on or off for every game. */
export function SoundButton({
  plain,
  labeled,
  then,
}: {
  plain?: boolean;
  /** Shows the label, as in a menu. */
  labeled?: boolean;
  then?: () => void;
}) {
  const on = useSoundOn();
  const icon = on ? 'sound' : 'muted';
  const label = on ? 'Mute sound' : 'Turn sound on';
  const flip = () => {
    setSound(!on);
    then?.();
  };
  if (plain)
    return (
      <button type="button" aria-label={label} title={label} onClick={flip}>
        <Icon name={icon} size={14} />
        {on ? 'Sound on' : 'Sound off'}
      </button>
    );
  return <BarButton compact={!labeled} icon={icon} label={label} onClick={flip} />;
}
