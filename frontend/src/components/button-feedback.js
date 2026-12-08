import './button-feedback.css';

// Small, honest button feedback: a button says what happened ("Copied" with a check) and goes back to normal, and a failed
// action gives a short shake. Nothing here decides whether something worked; callers pass the real result.
const timers = new WeakMap();

export function flashButton(button, text = 'Done', ms = 1800) {
  if (!button) return;
  clearTimeout(timers.get(button));
  if (!button.dataset.flashing) {
    button.dataset.flashing = '1';
    button._flashWas = [...button.childNodes];
    button.style.minWidth = button.offsetWidth + 'px';
  }
  const tick = document.createElement('i');
  tick.className = 'btn-tick'; tick.setAttribute('aria-hidden', 'true');
  button.replaceChildren(tick, document.createTextNode(text));
  button.classList.add('is-flash');
  timers.set(button, setTimeout(() => {
    button.replaceChildren(...(button._flashWas || []));
    button.classList.remove('is-flash');
    button.style.minWidth = '';
    delete button.dataset.flashing; delete button._flashWas;
  }, ms));
}

export function shakeButton(button) {
  if (!button) return;
  button.classList.remove('is-shake'); void button.offsetWidth; button.classList.add('is-shake');
  setTimeout(() => button.classList.remove('is-shake'), 420);
}

/** Copies text. Returns true when it worked; the button confirms or shakes, callers keep their own status line. */
export async function copyText(text, button, done = 'Copied') {
  try { await navigator.clipboard.writeText(text); flashButton(button, done); return true; }
  catch { shakeButton(button); return false; }
}
