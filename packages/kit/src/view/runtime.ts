// The runtime embedded in every game frame.
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import { answerCaptures } from '../capture/frame';
import { answerLocating } from '../locate/frame';
import { hearLive } from '../realtime/wire';
import * as view from './index';
import { hearRoom } from './room';
import { hearTilt } from './tilt';

/** A module as bundled code expects it, with itself as `default` too. */
const whole = (m: object) => ({ ...m, default: m });

/** Hands the frame its modules. `kit` holds the names of `zolvery` this frame carries. */
export function install(kit: object) {
  (window as any).__patchwork = answerLocating(
    answerCaptures({
      modules: {
        react: whole(React),
        'react/jsx-runtime': whole(jsx),
        'react-dom': whole(ReactDOM),
        zolvery: kit,
        'zolvery/view': view,
      },
      createRoot,
      onReveal: (id: string) => {
        if (!hearLive(id) && !hearTilt(id)) hearRoom(id);
      },
    }),
  );
}
