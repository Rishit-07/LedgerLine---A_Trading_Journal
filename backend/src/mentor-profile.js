/* The public face a mentor shows to students and people with a join link. Everything is checked here, never trusted from the browser. */
const clean = (v, max) => String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
const fail = (error) => { throw Object.assign(new Error(error), { status: 400 }); };
const PROMISE = /\bguarantee[sd]?\b[^.]{0,30}\b(profit|returns?|income|win)/i;

const SOCIALS = {
  website: null,
  linkedin: ['linkedin.com'],
  x: ['x.com', 'twitter.com'],
  youtube: ['youtube.com', 'youtu.be'],
  instagram: ['instagram.com'],
  telegram: ['t.me', 'telegram.me'],
  discord: ['discord.gg', 'discord.com'],
};

function link(value, label, hosts) {
  const raw = clean(value, 300);
  if (!raw) return '';
  let url;
  try { url = new URL(/^[a-z]+:\/\//i.test(raw) ? raw : 'https://' + raw); } catch { fail(`${label} is not a valid link.`); }
  if (url.protocol !== 'https:' || url.username || url.password || !url.hostname.includes('.')) fail(`${label} must be a full https link.`);
  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  if (hosts && !hosts.some((h) => host === h || host.endsWith('.' + h))) fail(`${label} must be a ${hosts[0]} link.`);
  return url.toString();
}

export function normalizeProfile(data = {}) {
  const headline = clean(data.headline, 100), bio = clean(data.bio, 1200);
  if (PROMISE.test(headline + ' ' + bio)) fail('Do not promise profit or returns. Describe your process and experience instead.');
  const years = data.years_experience === '' || data.years_experience == null ? null : Number(data.years_experience);
  if (years !== null && !(Number.isInteger(years) && years >= 0 && years <= 60)) fail('Years of experience must be a whole number from 0 to 60.');
  const socials = {};
  for (const [key, hosts] of Object.entries(SOCIALS)) {
    const url = link(data.socials?.[key], key[0].toUpperCase() + key.slice(1), hosts);
    if (url) socials[key] = url;
  }
  const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);
  const experience = list(data.experience, 6).map((e) => ({ role: clean(e?.role, 80), place: clean(e?.place, 80), period: clean(e?.period, 40), about: clean(e?.about, 240) })).filter((e) => e.role);
  const channels = list(data.channels, 6).map((c) => ({ label: clean(c?.label, 40), url: link(c?.url, 'Channel link') })).filter((c) => c.label && c.url);
  for (const text of [...experience.flatMap((e) => [e.role, e.about]), ...channels.map((c) => c.label)]) if (PROMISE.test(text)) fail('Do not promise profit or returns.');
  return { headline, bio, years_experience: years, experience, socials, channels };
}

export async function readProfile(db, uid) {
  const { rows: [p] } = await db.query('SELECT headline, bio, years_experience, experience, socials, channels FROM mentor_profiles WHERE user_id=$1', [uid]);
  return p ?? { headline: '', bio: '', years_experience: null, experience: [], socials: {}, channels: [] };
}

export async function saveProfile(db, uid, data) {
  const p = normalizeProfile(data);
  await db.query(`INSERT INTO mentor_profiles(user_id, headline, bio, years_experience, experience, socials, channels, updated_at)
    VALUES($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7::jsonb,now())
    ON CONFLICT (user_id) DO UPDATE SET headline=EXCLUDED.headline, bio=EXCLUDED.bio, years_experience=EXCLUDED.years_experience,
      experience=EXCLUDED.experience, socials=EXCLUDED.socials, channels=EXCLUDED.channels, updated_at=now()`,
    [uid, p.headline, p.bio, p.years_experience, JSON.stringify(p.experience), JSON.stringify(p.socials), JSON.stringify(p.channels)]);
  return p;
}
