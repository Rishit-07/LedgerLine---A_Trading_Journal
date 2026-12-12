import { h, iconButton } from './ui.js';
import { MAX_CHOICES, MAX_CHOICE_LENGTH } from './choice-values.js';

let nextId = 0;

export function choiceInputs(question) {
  const options = question.options = (question.options ?? []).slice(0, MAX_CHOICES);
  while (options.length < 2) options.push('');
  const rows = h('div', { class: 'ev-choice-rows' });
  const note = h('small', { id: 'ev-choice-error-' + ++nextId, class: 'ev-error ev-field-error', hidden: true });
  const add = iconButton('plus', 'Add option', () => {
    if (options.length >= MAX_CHOICES) return;
    options.push('');
    paint(options.length - 1);
  }, { 'data-no-icon': '' });
  const limit = h('small', { class: 'ev-note', text: 'Up to 8 options', role: 'status', hidden: true });
  const el = h('fieldset', { class: 'ev-choice-options' },
    h('legend', { text: 'Options' }), rows, h('div', { class: 'ev-choice-actions' }, add, limit), note);

  const editor = {
    el,
    get control() { return rows.querySelector('input'); },
    get surface() { return editor.control.parentElement; },
    show(message) {
      note.textContent = message || '';
      note.hidden = !message;
      editor.surface.classList.toggle('ev-invalid', Boolean(message));
      if (message) {
        editor.control.setAttribute('aria-invalid', 'true');
        editor.control.setAttribute('aria-describedby', note.id);
      } else {
        editor.control.removeAttribute('aria-invalid');
        editor.control.removeAttribute('aria-describedby');
      }
    },
  };
  function paint(focus) {
    rows.replaceChildren(...options.map((value, i) => {
      const label = 'Option ' + (i + 1);
      const input = h('input', { type: 'text', value, maxlength: MAX_CHOICE_LENGTH, placeholder: label, 'aria-label': label, oninput: () => {
        options[i] = input.value;
        editor.show();
      } });
      const remove = options.length > 2 && iconButton('x', 'Remove option ' + (i + 1), () => {
        if (options.length <= 2) return;
        options.splice(i, 1);
        paint(Math.min(i, options.length - 1));
      }, { 'data-no-icon': '' });
      return h('div', { class: 'ev-choice-row' }, h('span', { class: 'n-in ev-input-shell' }, input), remove);
    }));
    add.disabled = options.length >= MAX_CHOICES;
    limit.hidden = !add.disabled;
    editor.show();
    if (focus != null) rows.children[focus]?.querySelector('input')?.focus();
  }
  paint();
  return editor;
}
