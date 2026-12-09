// Creates Confluence space LD with a sample campaign brief page. Usage: node scripts/seed-confluence.mjs <site>.atlassian.net
const site = process.argv[2];
const auth = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');
async function c(path, opts = {}) {
  const r = await fetch(`https://${site}/wiki${path}`, { ...opts, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path} ${r.status} ${t.slice(0, 500)}`);
  return t ? JSON.parse(t) : {};
}
let space = (await c('/api/v2/spaces?keys=LD')).results?.[0];
if (!space) space = await c('/api/v2/spaces', { method: 'POST', body: JSON.stringify({ key: 'LD', name: 'Launch Desk Demo' }) });
console.log('Space', space.id);
const brief = `<h2>Campaign brief</h2>
<p>Launch date: 2027-03-15</p>
<p>Goal: 2,000 trial sign-ups for the new mobile app in the first 30 days.</p>
<p>Audience: small agency teams already using our web app.</p>
<h2>Channels</h2>
<ul><li>Launch webinar with a live demo</li><li>Paid ads on LinkedIn</li><li>Press release to SaaS trade press</li><li>Short launch video for social</li></ul>
<h2>Owners</h2>
<ul><li>Design: Nguyen Van Khanh</li><li>Content: Nguyen Van Khanh</li></ul>`;
const page = await c('/api/v2/pages', { method: 'POST', body: JSON.stringify({ spaceId: space.id, status: 'current', title: 'Spring Mobile Launch brief', body: { representation: 'storage', value: brief } }) });
console.log('Page', page.id, page._links?.base + page._links?.webui);
