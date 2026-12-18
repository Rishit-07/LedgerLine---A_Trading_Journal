// "Report a problem on this page": opens from the account menu on any signed-in page. It sends a ticket with the page's
// technical details and, only if the person chooses, a picture of the page. The picture comes from the browser's own
// share-this-tab prompt, so nothing is captured without a visible yes, and it is shown here before it is sent.
import { collectDiagnostics, describeDiagnostics } from './diagnostics.js';

let latestRequest = null;
let bound = false;
const MAX_BYTES = 3 * 1024 * 1024;
const el = (tag, text = '', cls = '') => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const canCapture = () => typeof navigator.mediaDevices?.getDisplayMedia === 'function' && !matchMedia('(pointer: coarse)').matches;

async function captureTab() {
  const stream = await navigator.mediaDevices.getDisplayMedia({ video: { displaySurface: 'browser' }, audio: false, preferCurrentTab: true });
  try {
    const video = document.createElement('video');
    video.muted = true; video.srcObject = stream;
    await video.play();
    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const scale = Math.min(1, 1600 / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(video.videoWidth * scale); canvas.height = Math.round(video.videoHeight * scale);
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const [type, quality] of [['image/png'], ['image/jpeg', 0.85], ['image/jpeg', 0.6]]) {
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, type, quality));
      if (blob && blob.size <= MAX_BYTES) return new File([blob], type === 'image/png' ? 'page.png' : 'page.jpg', { type });
    }
    throw new Error('The picture is too large. Attach a smaller screenshot instead.');
  } finally { for (const track of stream.getTracks()) track.stop(); }
}
const toBase64 = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] || '');
  reader.onerror = () => reject(new Error('Could not read the picture.'));
  reader.readAsDataURL(file);
});

export function openReportDialog() {
  if (!latestRequest || document.querySelector('dialog[data-report-problem]')) return;
  const request = latestRequest;
  const page = location.pathname;
  const dialog = el('dialog', '', 'ad-confirm');
  dialog.dataset.reportProblem = ''; dialog.dataset.noTrail = '';
  const title = el('h2', 'Report a problem on this page'); title.id = 'report-problem-title';
  dialog.setAttribute('aria-labelledby', title.id);
  const box = el('textarea', '', 'n-in'); box.maxLength = 1100; box.rows = 5;
  box.placeholder = 'What went wrong? What did you expect to happen?'; box.setAttribute('aria-label', 'What went wrong');
  const sharing = el('details'); sharing.append(el('summary', 'What gets shared with support'));
  const shared = el('pre'); shared.style.whiteSpace = 'pre-wrap'; sharing.append(shared);
  sharing.addEventListener('toggle', () => { shared.textContent = describeDiagnostics(collectDiagnostics()); });
  const status = el('p'); status.setAttribute('role', 'status');
  let picture = null;
  const preview = el('img'); preview.alt = 'Picture of this page that will be sent'; preview.hidden = true; preview.style.maxWidth = '100%';
  const showPicture = (file) => {
    if (preview.src) URL.revokeObjectURL(preview.src);
    picture = file; preview.hidden = !file;
    if (file) preview.src = URL.createObjectURL(file); else preview.removeAttribute('src');
    remove.hidden = !file;
  };
  const remove = el('button', 'Remove picture', 'btn btn-secondary'); remove.type = 'button'; remove.hidden = true;
  remove.addEventListener('click', () => showPicture(null));
  const bar = el('div', '', 'ad-bar');
  if (canCapture()) {
    const shoot = el('button', 'Take a picture of this page', 'btn btn-secondary'); shoot.type = 'button'; shoot.dataset.buttonIcon = 'camera';
    shoot.addEventListener('click', async () => {
      status.textContent = 'Your browser will ask to share this tab. Choose "This tab".';
      dialog.close();
      try { showPicture(await captureTab()); status.textContent = 'Picture added. Check it below before sending.'; }
      catch (error) { status.textContent = error?.name === 'NotAllowedError' ? 'No picture was taken.' : (error?.message || 'The picture could not be taken.'); }
      dialog.showModal();
    });
    bar.append(shoot);
  }
  const attach = el('input'); attach.type = 'file'; attach.accept = 'image/png,image/jpeg,image/webp'; attach.setAttribute('aria-label', 'Attach a screenshot');
  attach.addEventListener('change', () => {
    const file = attach.files[0]; attach.value = '';
    if (!file) return;
    if (file.size > MAX_BYTES) { status.textContent = 'Choose an image under 3 MB.'; return; }
    showPicture(file);
  });
  const cancel = el('button', 'Cancel', 'btn btn-secondary'); cancel.type = 'button';
  cancel.addEventListener('click', () => dialog.close());
  const send = el('button', 'Send to support', 'btn btn-primary'); send.type = 'button'; send.dataset.buttonIcon = 'send';
  send.addEventListener('click', async () => {
    if (!box.value.trim()) { status.textContent = 'Describe the problem first.'; box.focus(); return; }
    send.disabled = true; status.textContent = 'Sending…';
    try {
      const data = await request('/api/tickets', 'POST', { action: 'create', topic: 'Bug', priority: 'Normal',
        subject: ('Problem on ' + page).slice(0, 100), message: box.value.trim(), diagnostics: collectDiagnostics() });
      if (!data?.id) throw new Error('Ticket creation could not be confirmed.');
      let note = '';
      if (picture) {
        try { await request('/api/ticket-files', 'POST', { ticket: data.id, name: picture.name, data: await toBase64(picture) }); }
        catch { note = ' The picture could not be attached. You can add it from My tickets.'; }
      }
      status.textContent = `Sent. Your reference is ${data.ref}.${note} Replies appear in My tickets.`;
      box.value = ''; showPicture(null); box.disabled = true; cancel.textContent = 'Close'; send.hidden = true;
    } catch (error) { status.textContent = error.message || 'It could not be sent. Try again.'; send.disabled = false; }
  });
  bar.append(attach, remove, cancel, send);
  dialog.append(title, el('p', 'Support gets the page you are on, what you last pressed, and any error messages. It never gets what you typed into the journal, passwords or your trades unless you include them in a picture.'),
    box, sharing, preview, status, bar);
  dialog.addEventListener('close', () => { if (preview.src) URL.revokeObjectURL(preview.src); dialog.remove(); });
  document.body.append(dialog);
  dialog.showModal();
  box.focus();
}

export function bindHelpAnywhere(request) {
  latestRequest = request;
  if (bound) return;
  bound = true;
  document.addEventListener('ledgerline:report-problem', openReportDialog);
}
