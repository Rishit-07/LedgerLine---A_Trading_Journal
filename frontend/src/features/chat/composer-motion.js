const running = new WeakMap();
const reduced = () => globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
function play(el, frames, options) {
  if (!el?.animate) return;
  running.get(el)?.cancel();
  if (reduced()) return;
  running.set(el, el.animate(frames, options));
}

// Animate the incoming glyph, not its hit target. Hidden controls leave focus
// order immediately; toggling quickly never waits on a previous animation.
export function revealComposerGlyph(button) {
  const glyph = button?.querySelector('svg');
  play(glyph, [
    {opacity:.32, transform:'scale(.92)', filter:'blur(.55px)'},
    {opacity:1, transform:'scale(1)', filter:'blur(0)'},
  ], {duration:125, easing:'ease-out'});
}

// A pulse means the server returned this concrete message, not just a tap.
export function confirmChatMessage(root, id) {
  if (id == null) return;
  const row = [...root.querySelectorAll('[data-message-id]')].find(item=>item.dataset.messageId===String(id));
  const bubble = row?.querySelector('.ch-bubble');
  play(bubble, [
    {boxShadow:'0 0 0 0 var(--acc)'},
    {boxShadow:'0 0 0 3px transparent'},
  ], {duration:290, easing:'ease-out'});
}
