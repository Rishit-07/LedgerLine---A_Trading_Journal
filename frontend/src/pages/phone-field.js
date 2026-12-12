import { COUNTRIES, flag, guessCountry, splitNumber } from './phone-countries.js';
import './phone-field.css';

/* Adds a country picker (flag and calling code) in front of a phone input. The input keeps only the national digits;
   full() gives the +code number the rest of the page sends. */
export function attachPhoneField(input) {
  let country = guessCountry();
  const row = document.createElement('div'); row.className = 'phone-row';
  const trigger = document.createElement('button'); trigger.type = 'button'; trigger.className = 'phone-country n-in';
  trigger.setAttribute('aria-haspopup', 'listbox'); trigger.setAttribute('aria-expanded', 'false');
  const pop = document.createElement('div'); pop.className = 'phone-pop'; pop.hidden = true;
  const search = document.createElement('input'); search.type = 'search'; search.className = 'n-in'; search.placeholder = 'Search country or code'; search.setAttribute('aria-label', 'Search countries');
  const list = document.createElement('ul'); list.className = 'phone-list'; list.setAttribute('role', 'listbox'); list.id = 'phone-country-list';
  trigger.setAttribute('aria-controls', list.id);
  pop.append(search, list);
  input.before(row); row.append(trigger, input, pop);
  input.placeholder = 'Phone number'; input.inputMode = 'tel';

  const paintTrigger = () => {
    trigger.replaceChildren();
    const f = document.createElement('span'); f.className = 'phone-flag'; f.textContent = flag(country.iso); f.setAttribute('aria-hidden', 'true');
    const d = document.createElement('span'); d.textContent = '+' + country.dial;
    const c = document.createElement('span'); c.className = 'phone-chev'; c.setAttribute('aria-hidden', 'true');
    trigger.append(f, d, c);
    trigger.setAttribute('aria-label', 'Country code: ' + country.name + ' +' + country.dial);
  };
  const choose = (next) => { country = next; paintTrigger(); close(); input.focus(); input.dispatchEvent(new Event('input', { bubbles: true })); };
  let shown = [];
  const draw = () => {
    const q = search.value.trim().toLowerCase().replace(/^\+/, '');
    shown = COUNTRIES.filter((c) => !q || c.name.toLowerCase().includes(q) || c.dial.startsWith(q) || c.iso.toLowerCase() === q);
    list.replaceChildren(...shown.map((c) => {
      const li = document.createElement('li'); li.setAttribute('role', 'option'); li.tabIndex = -1; li.dataset.iso = c.iso;
      li.setAttribute('aria-selected', String(c === country));
      const f = document.createElement('span'); f.className = 'phone-flag'; f.textContent = flag(c.iso); f.setAttribute('aria-hidden', 'true');
      const n = document.createElement('span'); n.className = 'phone-name'; n.textContent = c.name;
      const d = document.createElement('span'); d.className = 'phone-dial'; d.textContent = '+' + c.dial;
      li.append(f, n, d);
      li.addEventListener('click', () => choose(c));
      li.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(c); }
        else if (e.key === 'ArrowDown') { e.preventDefault(); (li.nextElementSibling ?? li).focus(); }
        else if (e.key === 'ArrowUp') { e.preventDefault(); (li.previousElementSibling ?? search).focus(); }
      });
      return li;
    }));
    if (!shown.length) { const li = document.createElement('li'); li.className = 'phone-none'; li.textContent = 'No country found.'; list.append(li); }
  };
  function open() {
    if (input.readOnly) return;
    search.value = ''; draw(); pop.hidden = false; trigger.setAttribute('aria-expanded', 'true');
    // Scroll only the list, not the containing onboarding page.
    const selected = list.querySelector('[aria-selected=true]');
    list.scrollTop = selected ? Math.max(0, selected.offsetTop + selected.offsetHeight - list.clientHeight) : 0;
    search.focus();
  }
  function close() { pop.hidden = true; trigger.setAttribute('aria-expanded', 'false'); }
  trigger.addEventListener('click', () => (pop.hidden ? open() : close()));
  search.addEventListener('input', draw);
  search.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); list.querySelector('[role=option]')?.focus(); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[0]) choose(shown[0]); }
  });
  row.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !pop.hidden) { e.stopPropagation(); close(); trigger.focus(); } });
  document.addEventListener('click', (e) => { if (!row.contains(e.target)) close(); });

  // A full +44... number typed or pasted into the box picks the country and keeps the rest.
  const normalise = () => {
    const parsed = input.value.trim().startsWith('+') ? splitNumber(input.value) : null;
    if (parsed) { country = parsed.country; paintTrigger(); input.value = parsed.national; }
  };
  input.addEventListener('input', normalise);

  // The page locks the input while a code is sent; the picker follows.
  const readOnly = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'readOnly');
  Object.defineProperty(input, 'readOnly', { get() { return readOnly.get.call(this); }, set(v) { readOnly.set.call(this, v); trigger.disabled = !!v; if (v) close(); } });

  paintTrigger();
  return {
    full() { const digits = input.value.replace(/\D/g, '').replace(/^0+/, ''); return digits ? '+' + country.dial + digits : ''; },
    set(e164) { const parsed = e164 ? splitNumber(e164) : null; if (parsed) { country = parsed.country; input.value = parsed.national; } else input.value = e164 ?? ''; paintTrigger(); },
  };
}
