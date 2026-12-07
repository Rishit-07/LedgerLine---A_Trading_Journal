// Limit drag-to-close to the sheet chrome. The body remains freely scrollable.
export function isSheetDismissGesture(start, end) {
  const x = Math.abs(end.clientX - start.clientX);
  const y = end.clientY - start.clientY;
  return y >= 64 && y > x * 1.5;
}

export function bindMobileSheetDismiss(handle, { isOpen, dismiss, signal }) {
  let start;
  const clear = () => { start = undefined; };
  handle.addEventListener('pointerdown', event => {
    if (!isOpen() || !event.isPrimary || event.pointerType !== 'touch'
      || event.target.closest('a,button,input,select,textarea,[role="button"]')) return;
    start = { id: event.pointerId, clientX: event.clientX, clientY: event.clientY };
    handle.setPointerCapture(event.pointerId);
  }, { signal });
  handle.addEventListener('pointerup', event => {
    if (event.pointerId !== start?.id) return;
    const shouldClose = isOpen() && isSheetDismissGesture(start, event);
    clear();
    if (shouldClose) dismiss();
  }, { signal });
  handle.addEventListener('pointercancel', clear, { signal });
  handle.addEventListener('lostpointercapture', clear, { signal });
}
