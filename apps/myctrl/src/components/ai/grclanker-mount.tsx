import * as React from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { GrcLankerDockLoader } from './GrcLankerDockLoader';

import type { VoicePageContext } from '@/lib/voice/protocol';

let mounted: { root: Root; container: HTMLElement } | null = null;

function getOrCreateContainer(): HTMLElement {
  let container = document.getElementById('myctrl-grclanker-root');
  if (!container) {
    container = document.createElement('div');
    container.id = 'myctrl-grclanker-root';
    document.body.appendChild(container);
  }
  return container;
}

export function mountGrcLankerDock(context: VoicePageContext = {}) {
  const container = getOrCreateContainer();
  if (!mounted || mounted.container !== container || !mounted.container.isConnected) {
    if (mounted) {
      try {
        mounted.root.unmount();
      } catch {
        // Ignore stale unmount errors
      }
    }
    mounted = { root: createRoot(container), container };
  }
  mounted.root.render(
    <GrcLankerDockLoader {...context} />,
  );
}
