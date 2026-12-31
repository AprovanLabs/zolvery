// The runtime embedded in every game frame.
import * as React from 'react';
import * as jsx from 'react/jsx-runtime';
import * as ReactDOM from 'react-dom';
import { createRoot } from 'react-dom/client';
import { answerCaptures } from '../capture/frame';
import * as kit from '../index';
import { hearLive } from '../realtime/wire';
import * as view from './index';
import { hearRoom } from './room';
import { hearTilt } from './tilt';

(window as any).__patchwork = answerCaptures({
  modules: {
    react: React,
    'react/jsx-runtime': jsx,
    'react-dom': ReactDOM,
    zolvery: kit,
    'zolvery/view': view,
  },
  createRoot,
  onReveal: (id: string) => {
    if (!hearLive(id) && !hearTilt(id)) hearRoom(id);
  },
});
