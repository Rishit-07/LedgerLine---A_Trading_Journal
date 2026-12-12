export const MAX_CHOICES = 8;
export const MAX_CHOICE_LENGTH = 80;

// Match the event API's single-line normalization so local validation agrees with saving.
export function choiceValues(options) {
  return [...new Set((options ?? []).map(value => String(value ?? '')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f<>]/g, '')
    .replace(/[ \t]+/g, ' ').trim().slice(0, MAX_CHOICE_LENGTH).replace(/\s*\n+\s*/g, ' '))
    .filter(Boolean))].slice(0, MAX_CHOICES);
}
