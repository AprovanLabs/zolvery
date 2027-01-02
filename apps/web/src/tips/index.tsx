import { useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { OPEN_WEB } from '../app/shell';
import coffee from './coffee.svg';
import { TIP_URL } from './link';

function Footer() {
  const { offline } = useSession();
  if (offline) return null;
  return (
    <a href={TIP_URL} target="_blank" rel="noopener noreferrer">
      {/* Buy Me a Coffee's own logo, from its brand kit. */}
      <img src={coffee} width={11} height={16} alt="" />
      Buy me a coffee
    </a>
  );
}

// Only a tab surely in an ordinary browser offers tips. That also leaves them out
// of prerendered HTML, which the apps receive too.
export default defineFeature({
  slots: OPEN_WEB ? { 'home.footer': [{ order: 110, component: Footer }] } : {},
});
