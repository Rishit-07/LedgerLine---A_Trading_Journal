import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { Orb, defineOrbTheme } from 'orb-ui';

// Cloud is a visual only. The import and bridge states are owned by LedgerLine.
const theme = defineOrbTheme({
  name: 'cloud',
  preset: 'calm',
  appearance: {
    deepColor: '#102555', upperColor: '#284f9d', lowerColor: '#5177b3',
    highlightColor: '#b9cce1', launchColor: '#243b69',
  },
  geometry: { diameterRatio: .91, idleDotScale: 1 },
  motion: { idleSpeed: 2.4, entranceHoldMs: 0, entranceGrowMs: 0, entranceSettleMs: 0 },
});

export function mountStatusOrb(container) {
  const root = createRoot(container);
  root.render(createElement(Orb, {
    signal: { state: 'thinking' }, theme, interactive: false, size: 132,
    style: { '--orb-ui-size': '100%' },
  }));
  return () => root.unmount();
}
