/* Automatic checks on a mentor application. They only help the reviewer look in the right place: nothing here approves, rejects or hides an application. */
const DAY = 86_400_000;
const STRONG = /\b(guarantee[ds]?|assured (?:returns?|profits?)|sure[- ]?shot|risk[- ]?free|no[- ]loss|100\s?% (?:profit|accura\w+|win\w*)|double your (?:money|capital)|daily profits?|jackpot)\b/i;
const SOFT = /\b(tips?|signals?|calls?|vip|premium group|paid group|intraday calls?)\b/i;
const SHORTENERS = new Set(['bit.ly', 'tinyurl.com', 't.co', 'rb.gy', 'cutt.ly', 'goo.gl', 'is.gd', 'shorturl.at']);
const CHAT = new Set(['t.me', 'telegram.me', 'chat.whatsapp.com', 'wa.me', 'discord.gg']);
const SEBI_NUMBER = /^IN[AH]\d{9}$/i;

const host = (value) => { try { return new URL(value).hostname.replace(/^www\./, '').toLowerCase(); } catch { return ''; } };
const words = (...parts) => parts.filter((p) => typeof p === 'string').join(' \n ');
const quote = (text, re) => { const m = text.match(re); return m ? `“${m[0]}”` : ''; };

/**
 * @param r the stored application row
 * @param extra { documents: [{kind}], sharedWith: number (other applicants with the same phone or link), openReports: number, earlierRejections: number, now: Date }
 * @returns { level: 'review' | 'attention' | 'clear', flags: [{ level: 'high'|'warn'|'info', text }], passed: string[] }
 */
export function triage(r, { documents = [], sharedWith = 0, openReports = 0, earlierRejections = 0, now = new Date() } = {}) {
  const flags = [], passed = [];
  const flag = (level, text) => flags.push({ level, text });

  // Proof
  const kinds = new Set(documents.map((d) => d.kind));
  if (!r.live_photo && !r.has_live_photo) flag('high', 'No live camera photo.'); else passed.push('Live camera photo is there.');
  if (!kinds.has('id')) flag('high', 'No photo ID uploaded.'); else passed.push('Photo ID is there.');
  if (!kinds.has('certificate')) flag('high', 'No proof of teaching uploaded.'); else passed.push('Proof of teaching is there.');

  // Wording the applicant used about themselves
  const prose = words(r.bio, r.certifications, r.other_topic);
  const strong = quote(prose, STRONG);
  if (strong) flag('high', `Promises results in their own words: ${strong}. Mentors teach, they do not promise returns.`);
  const soft = !strong ? quote(prose, SOFT) : '';
  if (soft) flag('warn', `Mentions ${soft}. Check whether this is selling tips or calls, which is not allowed.`);
  if (typeof r.bio === 'string' && r.bio.trim().length < 80) flag('info', 'The bio is very short, so there is little to judge their teaching from.');

  // Links
  const links = [].concat(r.evidence_links ?? [], r.sample_link ? [r.sample_link] : []).filter((x) => typeof x === 'string');
  const hosts = links.map(host);
  if (hosts.some((h) => SHORTENERS.has(h))) flag('warn', 'A shortened link hides where it goes. Ask for the full address.');
  if (hosts.some((h) => CHAT.has(h))) flag('warn', 'A chat group link is not evidence of teaching.');
  if (links.some((l) => /^http:\/\//i.test(l))) flag('info', 'A link is not secure (http).');
  if (new Set(links.map((l) => l.trim().toLowerCase())).size < links.length) flag('info', 'The same link is listed more than once.');

  // Registration
  if (r.sebi_registered === true) {
    const number = String(r.sebi_reg_number ?? '').replace(/\s+/g, '');
    if (!SEBI_NUMBER.test(number)) flag('warn', 'The SEBI number is not in the usual form (INA or INH, then 9 digits).');
    else flag('info', `Check ${number.toUpperCase()} on the SEBI register before approving.`);
    const verify = host(r.sebi_verify_url ?? '');
    if (verify && !/(^|\.)sebi\.gov\.in$/.test(verify)) flag('warn', `The verification link is on ${verify}, not sebi.gov.in.`);
  } else if (r.sebi_registered === false) passed.push('Declared education only, not an adviser.');

  const students = Number(r.past_students_self_reported);
  if (Number.isFinite(students) && students >= 500) flag('warn', `Claims ${students} past students. Ask how this can be shown.`);

  // Other records
  if (sharedWith > 0) flag('high', `Shares a phone number or evidence link with ${sharedWith} other application${sharedWith === 1 ? '' : 's'}.`);
  if (openReports > 0) flag('high', `${openReports} open student report${openReports === 1 ? '' : 's'}.`);
  if (earlierRejections > 0) flag('info', `Declined ${earlierRejections} time${earlierRejections === 1 ? '' : 's'} before.`);
  const waited = r.submitted_at ? Math.floor((now - Date.parse(r.submitted_at)) / DAY) : 0;
  if (r.status === 'pending' && waited >= 3) flag('info', `Waiting ${waited} days for a decision.`);

  const level = flags.some((f) => f.level === 'high') ? 'review' : flags.some((f) => f.level === 'warn') ? 'attention' : 'clear';
  return { level, flags, passed };
}

export const TRIAGE_COLUMNS = 'id, user_id, status, submitted_at, bio, certifications, other_topic, evidence_links, sample_link, sebi_registered, sebi_reg_number, sebi_verify_url, past_students_self_reported';

/** The same phone number or any shared evidence link, per application. Failures are quiet so the queue still loads. */
export async function sharedCounts(pool, ids) {
  if (!ids.length) return new Map();
  try {
    const { rows } = await pool.query(`SELECT a.id::text AS id, count(DISTINCT b.id)::int AS n FROM mentor_verifications a
      JOIN mentor_verifications b ON b.user_id <> a.user_id AND b.status <> 'draft'
        AND ((regexp_replace(coalesce(a.phone,''),'\\D','','g') <> '' AND regexp_replace(coalesce(a.phone,''),'\\D','','g') = regexp_replace(coalesce(b.phone,''),'\\D','','g'))
          OR (a.evidence_links && b.evidence_links))
      WHERE a.id::text = ANY($1) GROUP BY a.id`, [ids]);
    return new Map(rows.map((r) => [r.id, r.n]));
  } catch { return new Map(); }
}
export async function reportCounts(pool, userIds) {
  if (!userIds.length) return new Map();
  try {
    const { rows } = await pool.query("SELECT mentor_id, count(*)::int AS n FROM mentor_reports WHERE mentor_id = ANY($1) AND status='open' GROUP BY mentor_id", [userIds]);
    return new Map(rows.map((r) => [r.mentor_id, r.n]));
  } catch { return new Map(); }
}
export async function rejectionCounts(pool, ids) {
  if (!ids.length) return new Map();
  try {
    const { rows } = await pool.query("SELECT verification_id::text AS id, count(*)::int AS n FROM mentor_review_events WHERE verification_id::text = ANY($1) AND action='rejected' GROUP BY verification_id", [ids]);
    return new Map(rows.map((r) => [r.id, r.n]));
  } catch { return new Map(); }
}
