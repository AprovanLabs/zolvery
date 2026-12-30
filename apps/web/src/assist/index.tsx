import { can } from 'zolvery/platform';
import { useSession } from '../app/api';
import { defineFeature, type EditorHandle } from '../app/features';
import { later } from '../app/ui';

const Assist = later(() => import('./Assist').then((m) => m.Assist), null);
const Budget = later(() => import('./Budget').then((m) => m.Budget), null);

function Gate(props: EditorHandle) {
  const { actor } = useSession();
  return props.draft.local || !can(actor, 'ai.use') ? null : <Assist {...props} />;
}

export default defineFeature({
  slots: {
    'editor.assist': [{ component: Gate }],
    'moderation.section': [{ component: Budget }],
  },
});
