// BoardUI Segmented Control, adapted from c87984b (MIT; see BOARDUI-LICENSE.txt).
import React, { useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';
import { ToggleButton, ToggleButtonGroup } from 'react-aria-components';
import './result-filter.css';

function ResultFilter({ buttons }) {
  const [selected, setSelected] = useState(() =>
    (buttons.find(button => button.getAttribute('aria-pressed') === 'true') ?? buttons[0]).dataset.historyResult);
  const [thumb, setThumb] = useState(null);
  const track = useRef(null);
  useLayoutEffect(() => {
    const group = track.current;
    const measure = () => {
      const active = group.querySelector('[data-selected]');
      if (!active) return;
      const next = { left: active.offsetLeft, top: active.offsetTop, width: active.offsetWidth, height: active.offsetHeight };
      setThumb(previous => previous && Object.keys(next).every(key => next[key] === previous[key]) ? previous : next);
    };
    measure();
    const resize = new ResizeObserver(measure);
    resize.observe(group);
    group.querySelectorAll('button').forEach(item => resize.observe(item));
    return () => resize.disconnect();
  }, [selected]);

  return <ToggleButtonGroup ref={track} aria-label="Trade result" selectionMode="single" disallowEmptySelection
    className="history-result-segments" selectedKeys={new Set([selected])} onSelectionChange={keys => {
      const id = keys.values().next().value;
      const button = buttons.find(item => item.dataset.historyResult === id);
      if (!button || id === selected) return;
      setSelected(id);
      button.click();
    }}>
    {thumb && <span aria-hidden="true" className="history-result-thumb"
      style={{ transform: 'translate(' + thumb.left + 'px,' + thumb.top + 'px)', width: thumb.width, height: thumb.height }} />}
    {buttons.map(button => {
      const id = button.dataset.historyResult;
      return <ToggleButton id={id} key={id} className="btn btn-secondary" data-no-icon="">
        {button.textContent}
      </ToggleButton>;
    })}
  </ToggleButtonGroup>;
}

export function enhanceResultFilter(buttons, signal) {
  const fallback = buttons[0]?.parentElement;
  if (!fallback?.isConnected || signal?.aborted || fallback.contains(document.activeElement)) return;
  const host = document.createElement('div');
  host.className = 'history-result-host';
  fallback.after(host);
  const root = createRoot(host);
  const cleanup = () => { root.unmount(); host.remove(); fallback.classList.remove('history-result-fallback-hidden'); };
  try {
    flushSync(() => root.render(<ResultFilter buttons={buttons} />));
    if (!host.querySelector('button')) { cleanup(); return; }
    fallback.classList.add('history-result-fallback-hidden');
    signal?.addEventListener('abort', cleanup, { once:true });
  } catch { cleanup(); }
}
