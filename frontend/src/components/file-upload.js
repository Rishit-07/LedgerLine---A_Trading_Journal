import './file-upload.css';
import { createUploadStamp, describeUploadRules, matchesUploadAccept, uploadFileProblem } from './upload-stamp.js';

const ICONS = {
  upload: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>',
  cloud: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"/><path d="M12 12v9"/><path d="m16 16-4-4-4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
  download: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/></svg>',
  alert: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>',
  image: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/></svg>',
  video: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>',
  audio: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3"/></svg>',
  sheet: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h2"/><path d="M14 13h2"/><path d="M8 17h2"/><path d="M14 17h2"/></svg>',
  archive: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M16 22h2a2 2 0 0 0 2-2V7l-5-5H6a2 2 0 0 0-2 2v18"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><circle cx="10" cy="20" r="2"/><path d="M10 7V6"/><path d="M10 12v-1"/><path d="M10 18v-2"/></svg>',
  file: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/></svg>',
};

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / (1024 ** idx);
  return `${val >= 10 || idx === 0 ? Math.round(val) : val.toFixed(1)} ${units[idx]}`;
}

function fileIcon(file) {
  const type = file.type || '';
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/')) return ICONS.image;
  if (type.startsWith('video/')) return ICONS.video;
  if (type.startsWith('audio/')) return ICONS.audio;
  if (type.includes('excel') || type.includes('sheet') || type.includes('csv') || /\.(csv|xlsx|xls)$/.test(name)) return ICONS.sheet;
  if (type.includes('zip') || type.includes('rar') || /\.(zip|rar|7z|gz)$/.test(name)) return ICONS.archive;
  return ICONS.file;
}

function fileTypeLabel(file) {
  const type = file.type || '';
  const name = (file.name || '').toLowerCase();
  if (type.startsWith('image/')) return 'Image';
  if (type.startsWith('video/')) return 'Video';
  if (type.startsWith('audio/')) return 'Audio';
  if (type.includes('pdf') || name.endsWith('.pdf')) return 'PDF';
  if (type.includes('csv') || name.endsWith('.csv')) return 'CSV';
  if (type.includes('html') || /\.(html|htm)$/.test(name)) return 'HTML';
  if (type.includes('excel') || type.includes('sheet') || /\.(xlsx|xls)$/.test(name)) return 'Excel';
  if (type.includes('zip') || type.includes('rar')) return 'Archive';
  if (type.includes('json') || name.endsWith('.json')) return 'JSON';
  if (type.includes('text') || name.endsWith('.txt')) return 'Text';
  return 'File';
}

export function createFileUpload(options = {}) {
  const {
    input: existingInput,
    label = '',
    accept = '*',
    maxSize = 50 * 1024 * 1024,
    maxFiles = 1,
    multiple = false,
    onFilesChange,
  } = options;

  const root = document.createElement('div');
  root.className = 'fu-root';

  if (label) {
    const heading = document.createElement('span');
    heading.className = 'fu-label';
    heading.textContent = label;
    root.append(heading);
  }

  const originalForm = existingInput?.form;
  const input = existingInput || document.createElement('input');
  input.type = 'file';
  if (accept && accept !== '*') input.accept = accept;
  input.multiple = Boolean(multiple);
  input.classList.add('fu-native-input');
  input.tabIndex = -1;
  if (label && !input.getAttribute('aria-label')) input.setAttribute('aria-label', label);

  const dropzone = document.createElement('div');
  dropzone.className = 'fu-dropzone';
  dropzone.innerHTML = `
    <div class="fu-drop-inner">
      <div class="fu-drop-icon">${ICONS.upload}</div>
      <div class="fu-drop-copy">
        <p class="fu-drop-title"><span class="fu-drop-instruction">Drop files here or </span><button type="button" class="fu-browse-btn">browse files</button></p>
        <p class="fu-drop-meta"></p>
      </div>
    </div>
  `;
  dropzone.prepend(input);
  const rules = describeUploadRules(accept, maxSize, maxFiles);
  dropzone.querySelector('.fu-drop-meta').textContent = rules;

  const filesSection = document.createElement('div');
  filesSection.className = 'fu-files';
  filesSection.hidden = true;
  filesSection.innerHTML = `
    <div class="fu-files-head">
      <h4 data-fu-count>Files (0)</h4>
      <div class="fu-files-actions">
        <button type="button" class="fu-head-btn" data-fu-add>${ICONS.cloud}<span>Add files</span></button>
        <button type="button" class="fu-head-btn" data-fu-clear>${ICONS.trash}<span>Remove all</span></button>
      </div>
    </div>
    <div class="fu-table-wrap">
      <table class="fu-table">
        <thead>
          <tr><th>Name</th><th>Type</th><th>Size</th><th>Actions</th></tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>
  `;

  const alertBox = document.createElement('div');
  alertBox.className = 'fu-alert';
  alertBox.setAttribute('role', 'status');
  alertBox.hidden = true;
  alertBox.innerHTML = `${ICONS.alert}<strong>File upload error(s)</strong>`;

  const stamp = createUploadStamp();
  dropzone.querySelector('.fu-drop-inner').before(stamp.root);
  root.append(dropzone, filesSection, alertBox);

  const browseBtn = dropzone.querySelector('.fu-browse-btn');
  const addBtn = filesSection.querySelector('[data-fu-add]');
  const clearBtn = filesSection.querySelector('[data-fu-clear]');
  const countHeading = filesSection.querySelector('[data-fu-count]');
  const tbody = filesSection.querySelector('tbody');

  let items = [];
  let errors = [];
  let syncingInput = false;

  const openPicker = () => input.click();
  browseBtn.addEventListener('click', (e) => { e.stopPropagation(); openPicker(); });
  addBtn.addEventListener('click', openPicker);
  dropzone.addEventListener('click', (e) => {
    if (!browseBtn.contains(e.target) && e.target !== input) openPicker();
  });

  function syncNativeInput() {
    syncingInput = true;
    try {
      const dt = new DataTransfer();
      for (const item of items) dt.items.add(item.file);
      input.files = dt.files;
    } catch {
      /* Environments without writable DataTransfer keep native selection. */
    } finally {
      syncingInput = false;
    }
  }

  function render() {
    filesSection.hidden = items.length === 0;
    countHeading.textContent = `Files (${items.length})`;
    addBtn.textContent = '';
    addBtn.insertAdjacentHTML('beforeend', `${ICONS.cloud}<span>${multiple ? 'Add files' : 'Replace file'}</span>`);
    tbody.replaceChildren(...items.map((item) => {
      const tr = document.createElement('tr');
      const nameTd = document.createElement('td');
      const wrap = document.createElement('div');
      wrap.className = 'fu-name-cell';

      const iconWrap = document.createElement('div');
      iconWrap.className = 'fu-file-icon';
      if (item.status === 'uploading') {
        const circ = 2 * Math.PI * 14;
        const offset = circ * (1 - Math.max(0, Math.min(100, item.progress)) / 100);
        iconWrap.innerHTML = `<svg class="fu-ring" viewBox="0 0 32 32" aria-hidden="true"><circle class="fu-ring-track" cx="16" cy="16" r="14"/><circle class="fu-ring-fill" cx="16" cy="16" r="14" stroke-dasharray="${circ}" stroke-dashoffset="${offset}"/></svg>${fileIcon(item.file)}`;
      } else {
        iconWrap.innerHTML = fileIcon(item.file);
      }

      const nameP = document.createElement('p');
      nameP.className = 'fu-file-name';
      nameP.textContent = item.status === 'uploading' ? `${item.file.name} (${Math.round(item.progress)}%)` : item.file.name;
      nameP.title = item.file.name;
      wrap.append(iconWrap, nameP);

      if (item.status === 'error') {
        const errBadge = document.createElement('span');
        errBadge.className = 'fu-badge fu-badge--error';
        errBadge.textContent = 'Error';
        wrap.append(errBadge);
      }
      nameTd.append(wrap);

      const typeTd = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = 'fu-badge';
      badge.textContent = fileTypeLabel(item.file);
      typeTd.append(badge);

      const sizeTd = document.createElement('td');
      sizeTd.className = 'fu-size';
      sizeTd.textContent = formatBytes(item.file.size);

      const actTd = document.createElement('td');
      const actWrap = document.createElement('div');
      actWrap.className = 'fu-row-actions';
      if (item.preview) {
        const dl = document.createElement('a');
        dl.className = 'fu-icon-btn';
        dl.href = item.preview;
        dl.download = item.file.name;
        dl.setAttribute('aria-label', `Download ${item.file.name}`);
        dl.innerHTML = ICONS.download;
        actWrap.append(dl);
      }
      if (item.status === 'error') {
        const retry = document.createElement('button');
        retry.type = 'button';
        retry.className = 'fu-icon-btn fu-icon-btn--danger';
        retry.setAttribute('aria-label', `Retry ${item.file.name}`);
        retry.innerHTML = ICONS.refresh;
        retry.onclick = () => openPicker();
        actWrap.append(retry);
      } else {
        const rem = document.createElement('button');
        rem.type = 'button';
        rem.className = 'fu-icon-btn';
        rem.setAttribute('aria-label', `Remove ${item.file.name}`);
        rem.innerHTML = ICONS.trash;
        rem.onclick = () => removeItem(item.id);
        actWrap.append(rem);
      }
      actTd.append(actWrap);

      tr.append(nameTd, typeTd, sizeTd, actTd);
      return tr;
    }));

    alertBox.hidden = errors.length < 2;
    alertBox.querySelectorAll('p').forEach((p) => p.remove());
    for (const msg of errors.slice(1)) {
      const p = document.createElement('p');
      p.textContent = msg;
      alertBox.append(p);
    }
  }

  function revokeItem(item) {
    if (item.preview) URL.revokeObjectURL(item.preview);
  }

  function dispatchSelectionChange() {
    // Drop and removal already update the internal list. Notify external
    // listeners without making this uploader append its own files again.
    syncingInput = true;
    try { input.dispatchEvent(new Event('change', { bubbles: true })); }
    finally { syncingInput = false; }
  }

  function clear() {
    items.forEach(revokeItem);
    items = [];
    errors = [];
    input.value = '';
    syncNativeInput();
    input.setCustomValidity('');
    stamp.clear();
    render();
    onFilesChange?.([]);
    dispatchSelectionChange();
  }

  function removeItems(matches) {
    items = items.filter(item => {
      if (!matches(item)) return true;
      revokeItem(item);
      return false;
    });
    errors = [];
    if (!items.length) input.value = '';
    syncNativeInput();
    input.setCustomValidity('');
    stamp.clear();
    render();
    onFilesChange?.(items.map((i) => i.file));
    dispatchSelectionChange();
  }

  function removeItem(id) { removeItems(item => item.id === id); }

  function addFiles(fileList) {
    const incoming = Array.from(fileList || []);
    if (!incoming.length) return;
    const nextErrors = [];
    const accepted = [];
    let rejected;
    const nextItems = multiple ? [...items] : [];
    if (!multiple) items.forEach(revokeItem);

    for (const file of incoming) {
      if (!multiple && nextItems.length >= 1) break;
      if (nextItems.length >= maxFiles) {
        const problem = `You can select up to ${maxFiles} ${maxFiles === 1 ? 'file' : 'files'}.`;
        rejected ??= { file, problem };
        nextErrors.push(problem);
        break;
      }
      const problem = uploadFileProblem(file, { accept, maxBytes: maxSize, allowEmpty: true });
      if (problem) {
        rejected ??= { file, problem };
        nextErrors.push(`${file.name}: ${problem}`);
        continue;
      }
      accepted.push(file);
      nextItems.push({
        id: `${file.name}-${file.size}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        file,
        preview: URL.createObjectURL(file),
        progress: 100,
        status: 'completed',
      });
    }

    items = nextItems;
    errors = nextErrors;
    syncNativeInput();
    input.setCustomValidity(errors[0] || '');
    if (rejected) stamp.show({
      phase: 'rejected', file: rejected.file, detail: rejected.problem, rules,
      title: rejected.file.name,
    });
    else if (accepted.length) stamp.show({
      phase: 'accepted', file: accepted.length === 1 ? accepted[0] : undefined,
      title: accepted.length > 1 ? `${accepted.length} files accepted` : undefined,
      detail: 'Ready for the next step. Not uploaded yet.',
    });
    render();
    onFilesChange?.(items.map((i) => i.file));
  }

  clearBtn.addEventListener('click', clear);

  input.addEventListener('change', () => {
    if (syncingInput) return;
    addFiles(input.files);
  });

  dropzone.addEventListener('dragenter', (e) => { e.preventDefault(); dropzone.classList.add('is-dragging'); });
  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('is-dragging'); });
  dropzone.addEventListener('dragleave', (e) => {
    if (!dropzone.contains(e.relatedTarget)) dropzone.classList.remove('is-dragging');
  });
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragging');
    addFiles(e.dataTransfer?.files);
    dispatchSelectionChange();
  });

  input.addEventListener('invalid', (e) => {
    e.preventDefault();
    if (stamp.root.dataset.phase !== 'rejected') {
      errors = [input.validationMessage || 'Choose a valid file.'];
      stamp.show({ phase: 'rejected', detail: errors[0], rules });
    }
    render();
    browseBtn.focus();
  });

  const form = originalForm || input.form;
  if (form) {
    form.addEventListener('reset', () => queueMicrotask(() => {
      items.forEach(revokeItem);
      items = [];
      errors = [];
      input.setCustomValidity('');
      stamp.clear();
      render();
    }));
  }

  render();

  return {
    root,
    input,
    clear,
    removeFiles(files) {
      const completed = new Set(files);
      if (completed.size) removeItems(item => completed.has(item.file));
    },
    setProgress(done, total) {
      if (!items.length) return;
      const pct = total > 0 ? Math.round((done / total) * 100) : 100;
      items = items.map((item) => ({
        ...item,
        progress: pct,
        status: done >= total ? 'completed' : 'uploading',
      }));
      render();
    },
    setFeedback(detail) { if (detail) stamp.show(detail); else stamp.clear(); },
    setError(message) {
      errors = message ? [message] : [];
      if (message) stamp.show({ phase:'rejected', file:items.length === 1 ? items[0].file : undefined, detail:message, rules });
      else stamp.clear();
      items = items.map((item) => message ? { ...item, status: 'error', error: message } : { ...item, status: 'completed', error: undefined });
      render();
    },
  };
}

// Vanilla adaptation of chatcn's Drop Zone, listed on 21st.dev (MIT).
// The existing input remains the sole source of the selection and stays in the tab order.
const exposedPicker = 'input[type="file"]:not([hidden]):not(.fu-native-input):not(.fu-field-native)';
let pickerCount = 0;

function decoratePicker(input) {
  // Leave attachment buttons and existing custom uploaders in charge of their own input.
  if (!input.matches(exposedPicker) || input.closest('.sr-only,.ws-visually-hidden,[data-custom-file-picker]')) return;
  const originalLabel = input.labels?.[0]?.textContent.trim().replace(/\s*\*\s*$/, '');
  if (!input.hasAttribute('aria-label') && !input.hasAttribute('aria-labelledby')) {
    input.setAttribute('aria-label', originalLabel || (input.multiple ? 'Browse files' : 'Browse for a file'));
  }

  const zone = document.createElement('span');
  zone.className = 'fu-field';
  const art = document.createElement('span');
  art.className = 'fu-field-icon';
  art.innerHTML = ICONS.upload;
  const copy = document.createElement('span');
  copy.className = 'fu-field-copy';
  const title = document.createElement('span');
  title.className = 'fu-field-title';
  title.setAttribute('aria-hidden', 'true');
  title.textContent = input.multiple ? 'Browse files' : 'Browse for a file';
  const status = document.createElement('span');
  status.className = 'fu-field-status';
  status.id = 'fu-field-status-' + (++pickerCount);
  const stamp = input.hasAttribute('data-file-stamp-managed') ? null : createUploadStamp({ compact:true });
  if (!stamp) status.setAttribute('aria-live', 'polite');
  const descriptions = (input.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean);
  input.setAttribute('aria-describedby', [...descriptions, status.id].join(' '));
  copy.append(title, status);
  input.before(zone);
  input.classList.add('fu-field-native');
  zone.append(input, art, copy);
  if (stamp) zone.after(stamp.root);

  const rulesForInput = () => describeUploadRules(input.accept, Number(input.dataset.uploadMaxBytes));
  function paint(message, rejectedFile, announce = false) {
    const files = Array.from(input.files ?? []);
    const file = rejectedFile || files[0];
    const problemFile = !message && files.find(selected => uploadFileProblem(selected, {
      accept:input.accept, maxBytes:Number(input.dataset.uploadMaxBytes), allowEmpty:!input.hasAttribute('data-upload-requires-bytes'),
    }));
    const problem = message || (problemFile && uploadFileProblem(problemFile, {
      accept:input.accept, maxBytes:Number(input.dataset.uploadMaxBytes), allowEmpty:!input.hasAttribute('data-upload-requires-bytes'),
    })) || (input.validity.customError && input.validationMessage) || '';
    zone.toggleAttribute('data-rejected', Boolean(problem));
    const next = (!stamp && problem) || (files.length === 1
      ? files[0].name + ' · ' + formatBytes(files[0].size)
      : files.length > 1 ? files.length + ' files selected' : (rulesForInput() || 'Or drag and drop here'));
    if (next !== status.textContent) status.textContent = next;
    if (!stamp) return;
    if (problem) {
      if (announce || !stamp.root.dataset.phase) stamp.show({ phase:'rejected',file:problemFile || file,detail:problem,rules:rulesForInput() });
    } else if (announce && files.length) {
      stamp.show({ phase:'accepted',file:files.length === 1 ? file : undefined,
        title:files.length > 1 ? `${files.length} files accepted` : undefined,detail:'Ready for the next step. Not uploaded yet.' });
    } else if (!files.length) stamp.clear();
  }

  zone.addEventListener('click', (event) => {
    if (event.target === input || input.matches(':disabled')) return;
    event.preventDefault(); // Avoid double activation when the zone is nested in a label.
    input.focus({ preventScroll: true });
    input.click();
  });
  input.addEventListener('change', () => queueMicrotask(() => paint(undefined, undefined, true)));
  const resetStamp = () => queueMicrotask(() => { stamp?.clear(); paint(); });
  input.form?.addEventListener('reset', resetStamp);
  input.closest('dialog')?.addEventListener('close', resetStamp);
  const reportDropRejection = (reason, file) => {
    paint(reason, file, true);
    if (!stamp) input.dispatchEvent(new CustomEvent('file-picker-rejected', { detail:{ file, reason } }));
  };
  const fileDrag = (event) => Array.from(event.dataTransfer?.types ?? []).includes('Files');
  for (const eventName of ['dragenter', 'dragover']) zone.addEventListener(eventName, (event) => {
    if (!fileDrag(event)) return;
    event.preventDefault();
    const disabled = input.matches(':disabled');
    zone.toggleAttribute('data-dragging', !disabled);
    event.dataTransfer.dropEffect = disabled ? 'none' : 'copy';
  });
  zone.addEventListener('dragleave', (event) => {
    if (!zone.contains(event.relatedTarget)) zone.removeAttribute('data-dragging');
  });
  zone.addEventListener('drop', (event) => {
    if (!fileDrag(event)) return;
    event.preventDefault();
    zone.removeAttribute('data-dragging');
    if (input.matches(':disabled')) return;
    const files = event.dataTransfer.files;
    if (!files.length) return;
    if (!input.multiple && files.length !== 1) return reportDropRejection('Drop one file at a time.', files[0]);
    const rejected = Array.from(files).find(file => !matchesUploadAccept(file, input.accept));
    if (rejected) return reportDropRejection(uploadFileProblem(rejected, { accept:input.accept }), rejected);
    try {
      input.files = files;
    } catch {
      return reportDropRejection('Drag and drop is unavailable. Browse for a file instead.',files[0]);
    }
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  paint();
}

export function initFilePickers() {
  const scan = (root) => {
    if (root.matches?.(exposedPicker)) decoratePicker(root);
    root.querySelectorAll(exposedPicker).forEach(decoratePicker);
  };
  scan(document);
  new MutationObserver((records) => {
    for (const record of records) for (const node of record.addedNodes) {
      if (node instanceof HTMLElement && node.isConnected) scan(node);
    }
  }).observe(document.body, { childList: true, subtree: true });
}
