import { useSession } from '../app/api';
import { defineFeature } from '../app/features';
import { TIP_URL } from './link';

function Footer() {
  const { offline } = useSession();
  if (offline) return null;
  return (
    <a href={TIP_URL} target="_blank" rel="noopener noreferrer">
      Buy Aprovan a coffee
    </a>
  );
}

export default defineFeature({
  sells: true,
  slots: { 'home.footer': [{ order: 110, component: Footer }] },
});
