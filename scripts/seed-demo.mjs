// Creates the LAUNCH demo project with one existing launch ("Sales Kickoff") plus some realistic slippage.
// Usage: FORGE_EMAIL / FORGE_API_TOKEN in env, node scripts/seed-demo.mjs <site>.atlassian.net
import { buildPlan, LABEL, toISO, addDays } from '../src/lib/plan.js';

const site = process.argv[2];
const auth = 'Basic ' + Buffer.from(`${process.env.FORGE_EMAIL}:${process.env.FORGE_API_TOKEN}`).toString('base64');
async function j(path, opts = {}) {
  const r = await fetch(`https://${site}${path}`, { ...opts, headers: { Authorization: auth, Accept: 'application/json', 'Content-Type': 'application/json' } });
  const t = await r.text();
  if (!r.ok) throw new Error(`${opts.method || 'GET'} ${path} ${r.status} ${t.slice(0, 500)}`);
  return t ? JSON.parse(t) : {};
}

const me = await j('/rest/api/3/myself');
let project;
try {
  project = await j('/rest/api/3/project/LAUNCH');
  console.log('Project LAUNCH exists');
} catch {
  await j('/rest/api/3/project', {
    method: 'POST',
    body: JSON.stringify({
      key: 'LAUNCH', name: 'Marketing Launches', projectTypeKey: 'software',
      projectTemplateKey: 'com.pyxis.greenhopper.jira:gh-simplified-kanban-classic', leadAccountId: me.accountId, assigneeType: 'UNASSIGNED',
    }),
  });
  project = await j('/rest/api/3/project/LAUNCH');
  console.log('Created project LAUNCH');
}
const types = project.issueTypes.filter((t) => !t.subtask);
const epicType = types.find((t) => t.hierarchyLevel === 1);
const taskType = types.find((t) => t.name === 'Task');

const today = toISO(Date.now());
const launchDate = addDays(today, 12);
const plan = buildPlan({ launchName: 'Sales Kickoff 2027', launchDate, brief: 'Internal kickoff with a webinar for partners.', today });
const epic = await j('/rest/api/3/issue', { method: 'POST', body: JSON.stringify({ fields: {
  project: { id: project.id }, issuetype: { id: epicType.id }, summary: 'Launch: Sales Kickoff 2027', duedate: launchDate,
  labels: [LABEL, plan.label, 'ld-epic'], assignee: { accountId: me.accountId },
} }) });
console.log('Epic', epic.key);

const tr = async (key, re) => {
  const { transitions } = await j(`/rest/api/3/issue/${key}/transitions`);
  const t = transitions.find((x) => re.test(x.to.name) || re.test(x.name));
  if (t) await j(`/rest/api/3/issue/${key}/transitions`, { method: 'POST', body: JSON.stringify({ transition: { id: t.id } }) });
};

for (const [n, t] of plan.tasks.entries()) {
  // Realistic slippage: early tasks done, one overdue, one unassigned, one blocked.
  const due = n === 2 ? addDays(today, -2) : t.due;
  const issue = await j('/rest/api/3/issue', { method: 'POST', body: JSON.stringify({ fields: {
    project: { id: project.id }, issuetype: { id: taskType.id }, parent: { key: epic.key }, summary: `[${t.role}] ${t.title}`,
    duedate: due, labels: t.asset ? [LABEL, plan.label, 'ld-asset'] : [LABEL, plan.label],
    ...(n === 4 ? {} : { assignee: { accountId: me.accountId } }),
  } }) });
  if (n < 2) await tr(issue.key, /done/i);
  if (n === 5) await j(`/rest/api/3/issue/${issue.key}`, { method: 'PUT', body: JSON.stringify({ update: { labels: [{ add: 'blocked' }] } }) });
  console.log(issue.key, t.title, due);
}
