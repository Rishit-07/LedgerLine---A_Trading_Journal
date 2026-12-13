import './upload-stamp.css';
import { describeUploadRules, matchesUploadAccept, uploadFileProblem, uploadFileType } from './upload-policy.js';

export { describeUploadRules, matchesUploadAccept, uploadFileProblem } from './upload-policy.js';

const phases = {
  accepted: ['Accepted', 'Ready for the next step.'],
  rejected: ['Rejected', 'Choose a different file and try again.'],
  uploading: ['Uploading', 'Keep this page open while the file uploads.'],
  uploaded: ['Uploaded', 'The upload is complete.'],
  failed: ['Not saved', 'The upload couldn’t be confirmed.'],
};

export function createUploadStamp({ compact = false } = {}) {
  const root = document.createElement('span');
  root.className = 'll-upload-stamp' + (compact ? ' ll-upload-stamp--compact' : '');
  root.innerHTML = `
    <span class="ll-upload-stamp__card" hidden aria-hidden="true">
      <span class="ll-upload-stamp__art">
        <svg viewBox="0 0 64 72" aria-hidden="true" focusable="false">
          <path class="ll-upload-stamp__sheet" d="M11 5h27l15 15v41a5 5 0 0 1-5 5H11a5 5 0 0 1-5-5V10a5 5 0 0 1 5-5Z"/>
          <path class="ll-upload-stamp__fold" d="M38 5v11a4 4 0 0 0 4 4h11ZM16 29h25m-25 7h18m-18 7h23"/>
        </svg>
        <span class="ll-upload-stamp__ink"></span><span class="ll-upload-stamp__type"></span>
      </span>
      <span class="ll-upload-stamp__copy">
        <strong class="ll-upload-stamp__title"></strong>
        <span class="ll-upload-stamp__detail"></span>
        <span class="ll-upload-stamp__rules"></span>
      </span>
    </span>
    <span class="ll-upload-stamp__live" role="status" aria-live="polite" aria-atomic="true"></span>`;
  const card = root.querySelector('.ll-upload-stamp__card');
  const ink = root.querySelector('.ll-upload-stamp__ink');
  const type = root.querySelector('.ll-upload-stamp__type');
  const heading = root.querySelector('.ll-upload-stamp__title');
  const description = root.querySelector('.ll-upload-stamp__detail');
  const limits = root.querySelector('.ll-upload-stamp__rules');
  const live = root.querySelector('.ll-upload-stamp__live');
  return {
    root,
    show({ phase, file, title, detail, rules } = {}) {
      if (!Object.hasOwn(phases, phase)) return;
      const [label, fallback] = phases[phase];
      const name = typeof file === 'string' ? file : file?.name;
      const extension = uploadFileType(file);
      const nextTitle = title || name || label;
      const nextDetail = detail || fallback;
      root.dataset.phase = phase;
      ink.textContent = label;
      type.textContent = extension;
      type.hidden = !extension;
      heading.textContent = nextTitle;
      description.textContent = nextDetail;
      limits.textContent = rules || '';
      limits.hidden = !rules;
      card.hidden = false;
      live.textContent = [label, nextTitle === label ? '' : nextTitle, nextDetail, rules].filter(Boolean).join('. ');
    },
    clear() {
      card.hidden = true;
      delete root.dataset.phase;
      live.textContent = '';
    },
  };
}
