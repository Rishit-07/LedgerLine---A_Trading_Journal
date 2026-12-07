export function writeNeedsConfirmation(error) {
  return error?.attemptedWrite === true || error?.name === 'TimeoutError' || error instanceof TypeError || error?.status >= 500;
}

export async function sendTicketAttachments(files, { maxBytes, isOnline, read, write }) {
  const kept = [], failed = [];
  let uncertain = false;
  for (const file of files) {
    if (file.size > maxBytes) {
      failed.push(file.name + ' (over 3 MB)');
      continue;
    }
    let attempted = false;
    try {
      if (!isOnline()) throw Object.assign(new Error('offline'), {reason:'offline'});
      const body = await read(file);
      if (!isOnline()) throw Object.assign(new Error('offline'), {reason:'offline'});
      attempted = true;
      await write(file,body);
    } catch (error) {
      const maybeSaved = attempted && writeNeedsConfirmation(error);
      if (maybeSaved || error?.reason === 'offline') kept.push(file);
      uncertain ||= maybeSaved;
      failed.push(file.name + ' (' + (maybeSaved ? 'upload not confirmed'
        : error?.reason === 'offline' ? 'offline' : error?.message || 'could not attach') + ')');
    }
  }
  return {kept,failed,uncertain};
}
