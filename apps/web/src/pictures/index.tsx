import { defineFeature } from '../app/features';
import { later } from '../app/ui';
import './pictures.css';

export default defineFeature({
  slots: {
    'account.profile': [
      {
        component: later(
          () => import('./Editor').then((m) => m.Editor),
          <div className="pic-editor pic-wait" />,
        ),
      },
    ],
  },
});
