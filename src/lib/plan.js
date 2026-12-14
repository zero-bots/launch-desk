// Pure planning + scoring logic. No Forge imports, so it runs under `node --test`.

export const LABEL = 'launch-desk';
const DAY = 86400000;

// Core launch playbook: offsets are days relative to launch day.
const CORE_TASKS = [
  { title: 'Finalize positioning & key messages', role: 'Product Marketing', offset: -21 },
  { title: 'Draft launch blog post', role: 'Content', offset: -14, asset: true },
  { title: 'Design launch visuals & social assets', role: 'Design', offset: -14, asset: true },
  { title: 'Update landing page', role: 'Web', offset: -10, asset: true },
  { title: 'Sales & support enablement kit', role: 'Enablement', offset: -7, asset: true },
  { title: 'Draft announcement email', role: 'Lifecycle', offset: -7, asset: true },
  { title: 'Schedule social posts', role: 'Social', offset: -5 },
  { title: 'Go / no-go review', role: 'Product Marketing', offset: -2 },
  { title: 'Launch day: publish & announce', role: 'Product Marketing', offset: 0 },
  { title: 'Post-launch results report', role: 'Analytics', offset: 7 },
];

// Extra tasks switched on by words in the brief.
const CHANNEL_TASKS = [
  { re: /\bwebinar|live ?stream|event\b/i, title: 'Set up webinar / event registration', role: 'Events', offset: -14 },
  { re: /\bpress\b|media outreach|journalist/i, title: 'Press release & media outreach', role: 'PR', offset: -10, asset: true },
  { re: /\bvideo|demo reel|trailer/i, title: 'Produce launch video', role: 'Design', offset: -12, asset: true },
  { re: /\bpartner|co-market/i, title: 'Brief partners & share co-marketing kit', role: 'Partnerships', offset: -10 },
  { re: /\bpaid|ads?\b|campaign budget|sponsored/i, title: 'Set up paid campaigns', role: 'Growth', offset: -5 },
  { re: /\binfluencer|creator/i, title: 'Brief influencers / creators', role: 'Social', offset: -10 },
  { re: /\blocali[sz]|translat/i, title: 'Localize launch content', role: 'Content', offset: -8, asset: true },
];

export function toISO(d) {
  return new Date(d).toISOString().slice(0, 10);
}

export function addDays(iso, n) {
  return toISO(Date.parse(iso + 'T00:00:00Z') + n * DAY);
}

export function slug(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'launch';
}

const MONTHS = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');

// Finds a launch date in free text: 2027-01-20, 20/01/2027 (d/m), "January 20, 2027", "20 Jan 2027".
export function findDate(text) {
  if (!text) return null;
  const t = String(text);
  let m = t.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/\b([A-Za-z]{3,9})\.? (\d{1,2})(?:st|nd|rd|th)?,? (20\d\d)\b/);
  if (m && MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) >= 0) return iso(m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, m[2]);
  m = t.match(/\b(\d{1,2})(?:st|nd|rd|th)? ([A-Za-z]{3,9})\.?,? (20\d\d)\b/);
  if (m && MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) >= 0) return iso(m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, m[1]);
  m = t.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b/);
  if (m) return iso(m[3], m[2], m[1]);
  return null;
}

function iso(y, mo, d) {
  const s = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  return Number.isNaN(Date.parse(s)) ? null : s;
}

// Role -> owner name from lines like "Design: Alice" or "Owner (Content) - Bob" in the brief.
export function findOwners(text) {
  const owners = {};
  for (const line of String(text || '').split(/\n|;/)) {
    const m = line.match(/^\s*[-*•]?\s*([A-Za-z &/]{2,30}?)\s*(?:owner)?\s*[:=–-]\s*@?([A-Za-z][\w .'-]{1,40})\s*$/i);
    if (m) owners[m[1].trim().toLowerCase()] = m[2].trim();
  }
  return owners;
}

/**
 * Builds the launch plan working back from launchDate.
 * Tasks whose due date already passed are pulled to `today` and flagged `compressed`.
 */
export function buildPlan({ launchName, launchDate, brief = '', today = toISO(Date.now()) }) {
  if (!launchName) throw new Error('launchName is required');
  if (!launchDate || Number.isNaN(Date.parse(launchDate))) throw new Error('launchDate must be YYYY-MM-DD');
  const extra = CHANNEL_TASKS.filter((t) => t.re.test(brief)).map(({ re, ...t }) => t);
  const owners = findOwners(brief);
  const tasks = [...CORE_TASKS, ...extra]
    .map((t) => {
      let due = addDays(launchDate, t.offset);
      const compressed = due < today;
      if (compressed) due = today;
      return { ...t, due, compressed, owner: owners[t.role.toLowerCase()] || null };
    })
    .sort((a, b) => a.due.localeCompare(b.due) || a.offset - b.offset);
  return {
    launchName,
    launchDate,
    label: `launch-${slug(launchName)}`,
    tasks,
    compressedCount: tasks.filter((t) => t.compressed).length,
  };
}

/**
 * Scores readiness from simplified issues:
 * { key, summary, due, done, assignee, blocked, asset, attachments }
 * and other launches [{ key, name, date }].
 */
export function assessReadiness({ launch, issues, otherLaunches = [], today = toISO(Date.now()) }) {
  const open = issues.filter((i) => !i.done);
  const overdue = open.filter((i) => i.due && i.due < today);
  const unassigned = open.filter((i) => !i.assignee);
  const blocked = open.filter((i) => i.blocked);
  const missingAssets = open.filter((i) => i.asset && !i.attachments && i.due && i.due <= addDays(today, 3));
  const conflicts = otherLaunches.filter(
    (o) => o.key !== launch.key && o.date && Math.abs(Date.parse(o.date) - Date.parse(launch.date)) <= 3 * DAY
  );
  const daysLeft = Math.round((Date.parse(launch.date) - Date.parse(today)) / DAY);
  const done = issues.length - open.length;

  let score = 100;
  score -= Math.min(40, overdue.length * 10);
  score -= Math.min(20, blocked.length * 10);
  score -= Math.min(15, unassigned.length * 3);
  score -= Math.min(15, missingAssets.length * 5);
  score -= Math.min(10, conflicts.length * 5);
  // Behind-schedule penalty: share of work left vs. time left in a 21-day runway.
  if (issues.length && daysLeft >= 0 && daysLeft < 21) {
    const expectedDone = 1 - daysLeft / 21;
    const actualDone = done / issues.length;
    if (actualDone < expectedDone) score -= Math.round((expectedDone - actualDone) * 20);
  }
  score = Math.max(0, Math.min(100, score));
  const status = score >= 80 ? 'On track' : score >= 50 ? 'At risk' : 'Off track';

  return {
    launch,
    today,
    daysLeft,
    score,
    status,
    progress: { done, total: issues.length },
    overdue,
    unassigned,
    blocked,
    missingAssets,
    conflicts,
  };
}

// Launches dated from today up to `days` ahead: the daily trigger checks these.
export function upcomingLaunches(launches, today = toISO(Date.now()), days = 7) {
  const until = addDays(today, days);
  return launches.filter((l) => l.date && l.date >= today && l.date <= until);
}

const list = (arr, f) => arr.map((x) => `  - ${f(x)}`).join('\n');

export function formatReport(r) {
  const out = [
    `Launch readiness: ${r.launch.name} (${r.launch.key}) - ${r.status}, score ${r.score}/100`,
    `Launch date ${r.launch.date} (${r.daysLeft >= 0 ? r.daysLeft + ' days left' : -r.daysLeft + ' days ago'}). Progress: ${r.progress.done}/${r.progress.total} tasks done.`,
  ];
  if (r.overdue.length) out.push(`Overdue (${r.overdue.length}):\n` + list(r.overdue, (i) => `${i.key} ${i.summary} (due ${i.due})`));
  if (r.blocked.length) out.push(`Blocked (${r.blocked.length}):\n` + list(r.blocked, (i) => `${i.key} ${i.summary}`));
  if (r.unassigned.length) out.push(`Unassigned (${r.unassigned.length}):\n` + list(r.unassigned, (i) => `${i.key} ${i.summary}`));
  if (r.missingAssets.length) out.push(`Assets due soon with no file attached (${r.missingAssets.length}):\n` + list(r.missingAssets, (i) => `${i.key} ${i.summary} (due ${i.due})`));
  if (r.conflicts.length) out.push(`Other launches within 3 days:\n` + list(r.conflicts, (o) => `${o.key} ${o.name} on ${o.date}`));
  if (out.length === 2) out.push('No risks found.');
  return out.join('\n');
}

// Plain text -> minimal Atlassian Document Format (one paragraph per line).
export function toADF(text) {
  return {
    type: 'doc',
    version: 1,
    content: String(text)
      .split('\n')
      .map((line) => (line ? { type: 'paragraph', content: [{ type: 'text', text: line }] } : { type: 'paragraph' })),
  };
}

export function toStorageHTML(text) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return String(text)
    .split('\n')
    .map((l) => `<p>${esc(l)}</p>`)
    .join('');
}

export function stripHTML(html) {
  return String(html || '')
    .replace(/<\/(p|li|h\d|tr|div)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
