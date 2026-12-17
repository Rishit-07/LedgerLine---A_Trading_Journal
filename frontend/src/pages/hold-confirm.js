// Preserve native keyboard/assistive activation. Only pointer activation requires a hold.
export function bindPointerHold(button, { duration, start, reset, commit, signal }) {
  let timer, pointer;
  const stop = () => {
    if (pointer === undefined) return;
    clearTimeout(timer);
    pointer = undefined;
    reset();
  };
  const cancelPointer = event => { if (event.pointerId === pointer) stop(); };
  button.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary || button.disabled || signal?.aborted) return;
    stop();
    pointer = event.pointerId;
    start();
    timer = setTimeout(() => {
      stop();
      if (button.isConnected && !button.disabled && !document.hidden) commit();
    }, duration);
  }, { signal });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    window.addEventListener(type, cancelPointer, { capture: true, signal });
  }
  button.addEventListener('pointerleave', cancelPointer, { signal });
  button.addEventListener('pointermove', event => {
    if (event.pointerId !== pointer) return;
    const { left, right, top, bottom } = button.getBoundingClientRect();
    if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) stop();
  }, { signal });
  button.addEventListener('blur', stop, { signal });
  window.addEventListener('blur', stop, { signal });
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); }, { signal });
  signal?.addEventListener('abort', stop, { once: true });
  button.addEventListener('click', event => { if (event.detail > 0) event.preventDefault(); }, { signal });
  return stop;
}
