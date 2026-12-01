// Citations for a photo, in the three styles art historians and students are asked for.
// Each citation is a list of parts; parts marked `i` are italic (the work's title), so the
// screen can show them in italics and a rich copy can keep them.

export const STYLES = ['Chicago', 'MLA', 'APA'];

// The style picked last, so someone citing several photos doesn't re-pick it each time.
let lastStyle = 'Chicago';
export const rememberedStyle = () => lastStyle;
export const rememberStyle = (style) => { lastStyle = style; };

// Where the object is held, as a citation names it.
const HOLDERS = {
  'The Met': 'The Metropolitan Museum of Art, New York',
  'Cleveland Museum of Art': 'The Cleveland Museum of Art',
  'Art Institute of Chicago': 'The Art Institute of Chicago',
  'Cooper Hewitt': 'Cooper Hewitt, Smithsonian Design Museum, New York',
  'Library of Congress': 'Library of Congress, Washington, D.C.',
};
const MUSEUMS = new Set(['The Met', 'Cleveland Museum of Art', 'Art Institute of Chicago', 'Cooper Hewitt']);
const MONTHS = ['Jan.', 'Feb.', 'Mar.', 'Apr.', 'May', 'June', 'July', 'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'];
const NOT_A_PERSON = /\b(co|company|press|inc|ltd|master|nasa|studio|works|foundry|brothers|bros|&|and|the|of)\b/i;

const upperFirst = (t) => (t ? t[0].toUpperCase() + t.slice(1) : t);
const endDot = (t) => (/[.!?]$/.test(t) ? t : `${t}.`);

// The catalogue's maker field, tidied: no birthplaces, catalogue notes or job titles.
function creatorOf(photo) {
  let who = (photo.who || '')
    .replace(/\s*\[from old catalog\]/i, '')
    .replace(/,\s*b\.\s[^,]*/g, '') // ", b. Germany 1852–1932"
    .replace(/\s*\([^)]*\)/g, '') // "(Toronto, Ont.)"
    .replace(/^(architect|artist|photographer|designer|printer|publisher)\s+/i, '')
    .trim()
    .replace(/[.,]+$/, '');
  return who;
}

// "Firstname Lastname" (or "Firstname H. Lastname") → ["Lastname", "Firstname H."], only when
// it plainly is one person's name.
function splitName(who) {
  if (who.includes(',') || NOT_A_PERSON.test(who)) return null;
  const words = who.split(/\s+/);
  const middleOk = words.length === 2 || (words.length === 3 && /^\p{Lu}\.$/u.test(words[1]));
  if (!middleOk || !words.every((w) => /^\p{Lu}/u.test(w))) return null;
  return [words[words.length - 1], words.slice(0, -1).join(' ')];
}
const initials = (given) => given.split(/\s+/).map((w) => `${w[0]}.`).join(' ');

// Catalogue mediums can run on into measurements, and some were cut short when gathered;
// keep the materials and drop the rest.
function mediumOf(c) {
  let m = (c.medium || '').replace(/,?\s*(H x W|Platemark|Sheet|Mount|Image|Overall|Diam\.?|Frame|Support)\s*:.*$/i, '').trim();
  // Mediums were stored up to 120 characters, so one that long may stop mid-word: end at its last full clause
  const cut = (c.medium || '').length >= 120 && m.length === (c.medium || '').trim().length;
  if (cut || (m.match(/\(/g) || []).length !== (m.match(/\)/g) || []).length) m = m.slice(0, m.lastIndexOf(',')).trim();
  return upperFirst(m.replace(/[.,;]+$/, ''));
}

function dateOf(photo) {
  const raw = photo.dateText || (photo.year ? String(photo.year) : '');
  // "ca. 1400–1400" → "ca. 1400"
  return raw.replace(/(\d+)\s*[–-]\s*\1\b/, '$1') || 'n.d.';
}

export function citationParts(photo, style, today = new Date()) {
  const c = photo.ctx || {};
  // Titles: catalogue *emphasis* marks out, no space before commas, no closing full stop
  const title = photo.title.replace(/\*/g, '').replace(/\s+,/g, ',').trim().replace(/([^.])\.$/, '$1');
  const who = creatorOf(photo);
  const date = dateOf(photo);
  const medium = mediumOf(c);
  const museum = MUSEUMS.has(photo.source);
  // Public Domain Image Archive pages name the library or museum that holds the original.
  const holder = photo.source === 'Public Domain Image Archive'
    ? [c.credit, 'Public Domain Image Archive'].filter(Boolean).join(', via ')
    : HOLDERS[photo.source] || photo.source;
  const url = photo.link || '';
  const name = splitName(who);
  const after = /[.!?]$/.test(title) ? ' ' : '. '; // no doubled full stop after the title

  if (style === 'MLA') {
    const author = name ? `${name[0]}, ${name[1]}` : who;
    const accessed = `${today.getDate()} ${MONTHS[today.getMonth()]} ${today.getFullYear()}`;
    return [
      author && { t: `${endDot(author)} ` },
      { t: title, i: true },
      { t: `${after}${date}, ${holder}${url ? `, ${url.replace(/^https?:\/\//, '')}` : ''}. Accessed ${accessed}.` },
    ].filter(Boolean);
  }
  if (style === 'APA') {
    const author = name ? `${name[0]}, ${initials(name[1])}` : who;
    const bracket = medium ? ` [${medium.split(/[,;]/)[0]}]` : '';
    const rest = `${bracket ? '. ' : after}${endDot(holder)}${url ? ` ${url}` : ''}`;
    return author
      ? [{ t: `${endDot(author)} (${date}). ` }, { t: title, i: true }, { t: bracket + rest }]
      : [{ t: title, i: true }, { t: `${bracket}${bracket ? '. ' : after}(${date})${rest.replace(/^[.]?\s/, '. ')}` }];
  }
  // Chicago, as art history uses it: maker, title, date, medium, holder, credit line, link.
  const tail = [date, medium, holder, museum && c.credit].filter(Boolean).map(endDot).join(' ');
  return [
    who && { t: `${endDot(who)} ` },
    { t: title, i: true },
    { t: `${after}${tail}${url ? ` ${url}.` : ''}` },
  ].filter(Boolean);
}

const escape = (t) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const citationText = (parts) => parts.map((p) => p.t).join('');
export const citationHtml = (parts) => parts.map((p) => (p.i ? `<i>${escape(p.t)}</i>` : escape(p.t))).join('');
