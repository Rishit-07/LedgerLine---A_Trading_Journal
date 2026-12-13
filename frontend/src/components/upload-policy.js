const knownTypes = {
  'image/jpeg':'JPEG', 'image/png':'PNG', 'image/webp':'WebP', 'image/gif':'GIF', 'image/svg+xml':'SVG',
  'video/mp4':'MP4', 'video/webm':'WebM', 'audio/mpeg':'MP3', 'audio/wav':'WAV',
  'text/csv':'CSV', 'application/csv':'CSV', 'text/plain':'TXT', 'text/html':'HTML',
  'text/markdown':'MD', 'application/json':'JSON', 'application/pdf':'PDF',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document':'DOCX',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet':'XLSX',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation':'PPTX',
  'image/*':'Images', 'video/*':'Videos', 'audio/*':'Audio', 'text/*':'Text files',
};
const tokensFor = accept => (accept || '').split(',').map(t => t.trim().toLowerCase()).filter(Boolean);
const extensionFor = name => /\.([a-z0-9]{1,8})$/i.exec(name || '')?.[1]?.toUpperCase() || '';

export function formatUploadBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  // Some features intentionally enforce decimal 120 KB / 1.5 MB limits.
  if (bytes >= 1000 && bytes % 1000 === 0 && bytes % 1024 !== 0) {
    return bytes >= 1_000_000 ? `${Number((bytes / 1_000_000).toFixed(2))} MB` : `${Number((bytes / 1000).toFixed(1))} KB`;
  }
  const units = ['B','KB','MB','GB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const value = bytes / (1024 ** idx);
  return `${Number(value.toFixed(value < 10 && idx > 0 ? 1 : 0))} ${units[idx]}`;
}

export function uploadFileType(file) {
  if (typeof file === 'string') return extensionFor(file);
  return extensionFor(file?.name) || knownTypes[file?.type]?.toUpperCase() || '';
}

export function matchesUploadAccept(file, accept) {
  if (!file) return false;
  const tokens = tokensFor(accept);
  if (!tokens.length || tokens.includes('*') || tokens.includes('*/*')) return true;
  const name = (file.name || '').toLowerCase();
  const type = (file.type || '').toLowerCase();
  return tokens.some(token => token.startsWith('.') ? name.endsWith(token)
    : token.endsWith('/*') ? type.startsWith(token.slice(0, -1))
    : type === token);
}

export function describeUploadRules(accept, maxBytes, maxFiles = 1) {
  const labels = [...new Set(tokensFor(accept).filter(t => t !== '*' && t !== '*/*').map(t => {
    if (t === '.jpg' || t === '.jpeg') return 'JPEG';
    if (t === '.htm') return 'HTML';
    if (t === '.webp') return 'WebP';
    if (t === '.webm') return 'WebM';
    return knownTypes[t] || (t.startsWith('.') ? t.slice(1).toUpperCase() : t);
  }))];
  const formats = labels.length ? labels.join(', ') : '';
  const size = Number.isFinite(maxBytes) && maxBytes > 0 ? `Up to ${formatUploadBytes(maxBytes)}${maxFiles > 1 ? ' each' : ''}` : '';
  const count = maxFiles > 1 ? `Up to ${maxFiles} files` : '';
  return [formats, size, count].filter(Boolean).join(' · ');
}

export function uploadFileProblem(file, { accept, maxBytes, allowEmpty = false } = {}) {
  if (!file) return 'Choose a file first.';
  if (!matchesUploadAccept(file, accept)) {
    const type = uploadFileType(file);
    return type ? `${type} isn’t an accepted format.` : 'This file type isn’t accepted.';
  }
  if (!file.size && !allowEmpty) return 'This file is empty.';
  if (Number.isFinite(maxBytes) && maxBytes > 0 && file.size > maxBytes) return `This file exceeds the ${formatUploadBytes(maxBytes)} limit.`;
  return '';
}
