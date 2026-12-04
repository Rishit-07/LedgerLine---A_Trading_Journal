import { el, btn, field } from './ui.js';
import { toast } from '../notifications/toast.js';
import './mentor-profile.css';

const SOCIALS = [['website', 'Website'], ['linkedin', 'LinkedIn'], ['x', 'X'], ['youtube', 'YouTube'], ['instagram', 'Instagram'], ['telegram', 'Telegram'], ['discord', 'Discord']];
const initials = (name) => String(name || 'M').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || 'M';
const safe = (url) => { try { const u = new URL(url); return u.protocol === 'https:' ? u.toString() : null; } catch { return null; } };
export const hasProfile = (p) => Boolean(p && (p.headline || p.bio || p.experience?.length || p.channels?.length || Object.keys(p.socials ?? {}).length));

function links(items) {
  const row = el('div', 'mp-links');
  for (const [label, url] of items) {
    const href = safe(url); if (!href) continue;
    const a = el('a', 'btn btn-secondary', label); a.href = href; a.target = '_blank'; a.rel = 'noopener noreferrer nofollow'; row.append(a);
  }
  return row;
}

/** What a student reads about the mentor: who they are, where they worked, where else to find them. */
export function mentorProfileCard(profile, { name = 'Your mentor', spaceFocus = '' } = {}) {
  const card = el('section', 'mp-card');
  const top = el('div', 'mp-top');
  const avatar = el('span', 'mp-avatar', initials(name)); avatar.setAttribute('aria-hidden', 'true');
  const who = el('div'); who.append(el('h4', '', name));
  if (profile?.headline) who.append(el('p', 'mp-headline', profile.headline));
  const facts = [profile?.years_experience != null ? `${profile.years_experience} ${profile.years_experience === 1 ? 'year' : 'years'} of experience` : '', spaceFocus].filter(Boolean);
  if (facts.length) who.append(el('p', 'mt-note', facts.join(' · ')));
  top.append(avatar, who); card.append(top);
  if (!hasProfile(profile)) { card.append(el('p', 'mt-note', 'Your mentor has not added a profile yet.')); return card; }
  if (profile.bio) card.append(el('p', 'mt-prose', profile.bio));
  if (profile.experience?.length) {
    const list = el('ol', 'mp-timeline');
    for (const e of profile.experience) {
      const li = el('li'); li.append(el('strong', '', e.role));
      const meta = [e.place, e.period].filter(Boolean).join(' · '); if (meta) li.append(el('span', 'mt-note', meta));
      if (e.about) li.append(el('p', '', e.about));
      list.append(li);
    }
    card.append(el('strong', '', 'Experience'), list);
  }
  const socials = SOCIALS.filter(([k]) => profile.socials?.[k]).map(([k, label]) => [label, profile.socials[k]]);
  if (socials.length) card.append(el('strong', '', 'Find them online'), links(socials));
  if (profile.channels?.length) card.append(el('strong', '', 'Channels'), links(profile.channels.map((c) => [c.label, c.url])));
  return card;
}

/** The mentor's own editor. `save(profile)` posts it and resolves when stored. */
export function mentorProfileEditor(profile, { save }) {
  const p = { headline: '', bio: '', years_experience: null, experience: [], socials: {}, channels: [], ...profile };
  const form = el('form', 'ws-form mp-editor'); form.noValidate = true;
  const input = (value, max, ph = '', type = 'text') => { const i = el('input'); i.type = type; i.value = value ?? ''; i.maxLength = max; i.placeholder = ph; return i; };
  const headline = input(p.headline, 100, 'For example: Risk and process coach'), years = input(p.years_experience ?? '', 2, '', 'number'); years.min = 0; years.max = 60;
  const bio = el('textarea'); bio.rows = 5; bio.maxLength = 1200; bio.value = p.bio; bio.placeholder = 'Who you coach, how you teach, what students can expect. Describe your process, never promise profit.';
  form.append(field('Headline', headline), field('Years of experience', years), field('About you', bio));

  const socials = {}; const grid = el('div', 'mt-grid');
  for (const [key, label] of SOCIALS) { socials[key] = input(p.socials[key] ?? '', 300, 'https://'); grid.append(field(label, socials[key])); }
  form.append(el('strong', '', 'Where students can find you'), grid);

  const rows = (title, hint, max, make, items) => {
    const box = el('div', 'mp-rows'); const list = el('div', 'mp-row-list');
    const add = (value = {}) => { const row = make(value); const rm = btn('Remove', 'btn-secondary', () => row.remove()); row.append(rm); list.append(row); };
    for (const item of items) add(item);
    box.append(el('strong', '', title), el('p', 'mt-note', hint), list, btn('Add another', 'btn-secondary', () => { if (list.children.length >= max) { toast(`You can add up to ${max}.`); return; } add(); }));
    return { box, list };
  };
  const exp = rows('Experience', 'Up to six roles. Facts students can check.', 6, (v) => {
    const row = el('div', 'n-in mp-row'); const r = input(v.role, 80, 'Role'), pl = input(v.place, 80, 'Where'), pe = input(v.period, 40, 'When'), ab = input(v.about, 240, 'One line about it');
    row.append(r, pl, pe, ab); row.read = () => ({ role: r.value, place: pl.value, period: pe.value, about: ab.value }); return row;
  }, p.experience);
  const ch = rows('Channels', 'Up to six: a YouTube channel, a Telegram group, a newsletter.', 6, (v) => {
    const row = el('div', 'n-in mp-row'); const l = input(v.label, 40, 'Name'), u = input(v.url, 300, 'https://');
    row.append(l, u); row.read = () => ({ label: l.value, url: u.value }); return row;
  }, p.channels);
  form.append(exp.box, ch.box);
  form.append(btn('Save profile', 'btn-primary', async () => {
    await save({
      headline: headline.value, bio: bio.value, years_experience: years.value === '' ? null : Number(years.value),
      socials: Object.fromEntries(Object.entries(socials).map(([k, i]) => [k, i.value])),
      experience: [...exp.list.children].map((r) => r.read()), channels: [...ch.list.children].map((r) => r.read()),
    });
    toast('Profile saved. Students see it now.');
  }));
  return form;
}
