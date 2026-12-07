export async function downloadBackup(request, save) {
  const archive = await request('/api/account/export?format=zip', 'GET');
  // The server writes a ZIP32 end-of-central-directory record with no comment.
  // Never open the reset gate if the response was incomplete or came from an old API.
  const invalid = () => new Error('The backup did not finish. Try downloading it again before clearing.');
  if (!archive || typeof archive.slice !== 'function' || archive.size < 22) throw invalid();
  const footer = new DataView(await archive.slice(-22).arrayBuffer());
  if (footer.getUint32(0, true) !== 0x06054b50 || footer.getUint16(20, true) !== 0
    || footer.getUint16(10, true) < 1
    || footer.getUint32(12, true) + footer.getUint32(16, true) !== archive.size - 22) throw invalid();
  save('ledgerline-backup.zip', archive);
}
