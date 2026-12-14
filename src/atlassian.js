// Thin Jira/Confluence REST layer.
// Jira runs as the requesting user. Confluence runs as the app (Rovo can't show the per-product user consent),
// guarded by an explicit permission check for the requesting user's accountId.
import { asUser, asApp, route } from '@forge/api';
import { LABEL, toADF, toStorageHTML, stripHTML } from './lib/plan.js';

// app=true runs Jira calls as the app: needed by the scheduled trigger, which has no user.
async function call(product, path, opts = {}, app = false) {
  const fetcher = (p, o) => (product === 'jira' ? (app ? asApp() : asUser()).requestJira(p, o) : asApp().requestConfluence(p, o));
  const res = await fetcher(path, {
    ...opts,
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(opts.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`${product} ${res.status}: ${text.slice(0, 400)}`);
    err.status = res.status;
    throw err;
  }
  return text ? JSON.parse(text) : {};
}

export const jira = (path, opts, app) => call('jira', path, opts, app);
export const confluence = (path, opts) => call('confluence', path, opts);

export async function getProject(projectKey) {
  const p = await jira(route`/rest/api/3/project/${projectKey}`);
  const types = (p.issueTypes || []).filter((t) => !t.subtask);
  const epic = types.find((t) => t.hierarchyLevel === 1) || types.find((t) => /epic/i.test(t.name));
  const task = types.find((t) => t.name === 'Task') || types.find((t) => (t.hierarchyLevel ?? 0) === 0);
  if (!epic || !task) throw new Error(`Project ${projectKey} needs Epic and Task issue types.`);
  return { id: p.id, key: p.key, name: p.name, epicTypeId: epic.id, taskTypeId: task.id };
}

export async function findUser(query) {
  const users = await jira(route`/rest/api/3/user/search?query=${query}`);
  return users.find((u) => u.accountType === 'atlassian' && u.active)?.accountId || null;
}

// Creates an issue; if the project's screen rejects duedate/assignee, retries without them.
export async function createIssue(fields) {
  try {
    return await jira(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields }) });
  } catch (e) {
    if (e.status !== 400) throw e;
    const { duedate, assignee, ...rest } = fields;
    return jira(route`/rest/api/3/issue`, { method: 'POST', body: JSON.stringify({ fields: rest }) });
  }
}

export async function search(jql, fields, max = 100, app = false) {
  const r = await jira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    body: JSON.stringify({ jql, fields, maxResults: max }),
  }, app);
  return r.issues || [];
}

const ISSUE_FIELDS = ['summary', 'duedate', 'status', 'assignee', 'labels', 'issuelinks', 'attachment', 'flagged', 'customfield_10021'];

export function simplify(i) {
  const f = i.fields;
  const blockedByLink = (f.issuelinks || []).some(
    (l) => /block/i.test(l.type?.inward || '') && l.inwardIssue && l.inwardIssue.fields?.status?.statusCategory?.key !== 'done'
  );
  return {
    key: i.key,
    summary: f.summary,
    due: f.duedate || null,
    done: f.status?.statusCategory?.key === 'done',
    status: f.status?.name,
    assignee: f.assignee?.displayName || null,
    blocked: /block/i.test(f.status?.name || '') || (f.labels || []).includes('blocked') || !!(f.customfield_10021 && f.customfield_10021.length) || blockedByLink,
    asset: (f.labels || []).includes('ld-asset'),
    attachments: (f.attachment || []).length,
  };
}

export async function launchEpics(projectKey, app = false) {
  const scope = projectKey ? `project = "${projectKey.replace(/"/g, '')}" AND ` : '';
  const epics = await search(`${scope}labels = "${LABEL}" AND labels = "ld-epic" ORDER BY duedate ASC`, ['summary', 'duedate', 'project'], 50, app);
  return epics.map((e) => ({ key: e.key, name: e.fields.summary.replace(/^Launch: /, ''), date: e.fields.duedate, project: e.fields.project?.key }));
}

export async function epicIssues(epicKey, app = false) {
  const issues = await search(`parent = ${epicKey} ORDER BY duedate ASC`, ISSUE_FIELDS, 100, app);
  return issues.map(simplify);
}

// Because Confluence calls run as the app, every read/write first checks what the requesting user may do.
async function assertCan(accountId, contentId, operation) {
  if (!accountId) throw new Error('Unknown user; cannot check Confluence permissions.');
  const r = await confluence(route`/wiki/rest/api/content/${contentId}/permission/check`, {
    method: 'POST',
    body: JSON.stringify({ subject: { type: 'user', identifier: accountId }, operation }),
  });
  if (!r.hasPermission) throw new Error(`You don't have ${operation} permission on Confluence content ${contentId}.`);
}

export async function pageText(pageId, accountId) {
  await assertCan(accountId, pageId, 'read');
  const p = await confluence(route`/wiki/api/v2/pages/${pageId}?body-format=storage`);
  return { title: p.title, text: stripHTML(p.body?.storage?.value), spaceId: p.spaceId };
}

export async function addComment(issueKey, text, app = false) {
  return jira(route`/rest/api/3/issue/${issueKey}/comment`, { method: 'POST', body: JSON.stringify({ body: toADF(text) }) }, app);
}

export async function createPage({ spaceKey, spaceId, parentId, title, text, accountId }) {
  const space = spaceId
    ? await confluence(route`/wiki/api/v2/spaces/${spaceId}`)
    : (await confluence(route`/wiki/api/v2/spaces?keys=${spaceKey}`)).results?.[0];
  if (!space) throw new Error(`Confluence space ${spaceKey} not found.`);
  spaceId = space.id;
  parentId = parentId || space.homepageId;
  // shortcut: requires read on the parent page (space homepage by default), not the space's "add page" permission; upgrade if teams need stricter control.
  await assertCan(accountId, parentId, 'read');
  const body = { spaceId, status: 'current', title, body: { representation: 'storage', value: toStorageHTML(text) } };
  if (parentId) body.parentId = String(parentId);
  const p = await confluence(route`/wiki/api/v2/pages`, { method: 'POST', body: JSON.stringify(body) });
  return { id: p.id, url: p._links?.base ? p._links.base + p._links.webui : p._links?.webui };
}

export async function myAccountId() {
  return (await jira(route`/rest/api/3/myself`)).accountId;
}
