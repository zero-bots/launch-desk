import ResolverModule from '@forge/resolver';

// @forge/resolver is CommonJS; under "type": "module" the default import is the exports object.
const Resolver = ResolverModule.default ?? ResolverModule;

import { buildPlan, findDate, assessReadiness, formatReport, toISO, upcomingLaunches, LABEL } from './lib/plan.js';
import {
  getProject, findUser, createIssue, launchEpics, epicIssues, pageText, addComment, createPage, myAccountId,
} from './atlassian.js';

const fail = (message) => ({ ok: false, message });

// Rovo passes inputs as top-level payload fields, plus payload.context (jira/confluence) and the user's accountId.
const accountIdOf = async (payload, context) =>
  context?.principal?.accountId || payload?.context?.accountId || context?.accountId || (await myAccountId());

// ---- create-launch-plan ----------------------------------------------------
export async function createLaunchPlan(payload, context) {
  try {
    let { projectKey, launchName, launchDate, brief = '', confluencePageId } = payload;
    projectKey = projectKey || payload.context?.jira?.projectKey;
    confluencePageId = confluencePageId || payload.context?.confluence?.contentId;
    if (!projectKey) return fail('Tell me which Jira project key to plan the launch in (for example MKT).');

    const requester = await accountIdOf(payload, context);
    if (confluencePageId) {
      const page = await pageText(confluencePageId, requester);
      brief = `${brief}\n${page.text}`;
      launchName = launchName || page.title;
    }
    launchDate = launchDate || findDate(brief);
    if (!launchName) return fail('What is the launch called?');
    if (!launchDate) return fail('What is the launch date (YYYY-MM-DD)?');

    const plan = buildPlan({ launchName, launchDate, brief });
    const project = await getProject(projectKey);
    const labels = [LABEL, plan.label];

    const epic = await createIssue({
      project: { id: project.id },
      issuetype: { id: project.epicTypeId },
      summary: `Launch: ${launchName}`,
      duedate: launchDate,
      labels: [...labels, 'ld-epic'],
      description: { type: 'doc', version: 1, content: [{ type: 'paragraph', content: [{ type: 'text', text: (brief.trim() || `Launch plan for ${launchName}`).slice(0, 30000) }] }] },
      ...(requester ? { assignee: { accountId: requester } } : {}),
    });

    const ownerIds = {};
    const created = [];
    for (const t of plan.tasks) {
      let assignee = requester;
      if (t.owner) {
        ownerIds[t.owner] ??= await findUser(t.owner).catch(() => null);
        assignee = ownerIds[t.owner] || requester;
      }
      const issue = await createIssue({
        project: { id: project.id },
        issuetype: { id: project.taskTypeId },
        parent: { key: epic.key },
        summary: `[${t.role}] ${t.title}`,
        duedate: t.due,
        labels: t.asset ? [...labels, 'ld-asset'] : labels,
        ...(assignee ? { assignee: { accountId: assignee } } : {}),
      });
      created.push({ key: issue.key, task: t.title, role: t.role, due: t.due, owner: t.owner || 'you' });
    }

    return {
      ok: true,
      message: `Created epic ${epic.key} with ${created.length} tasks for "${launchName}" (launch ${launchDate}).` +
        (plan.compressedCount ? ` ${plan.compressedCount} tasks were already past their ideal date and are due today.` : ''),
      epicKey: epic.key,
      tasks: created,
    };
  } catch (e) {
    console.error(e);
    return fail(`Could not create the plan: ${e.message}`);
  }
}

// ---- readiness-check -------------------------------------------------------
async function readiness(projectKey, epicKey) {
  const launches = await launchEpics(null);
  const own = launches.filter((l) => !projectKey || l.project === projectKey);
  let launch = epicKey ? launches.find((l) => l.key === epicKey.toUpperCase()) : null;
  if (!launch) {
    const today = toISO(Date.now());
    launch = own.find((l) => l.date >= today) || own[own.length - 1];
  }
  if (!launch) return null;
  const issues = await epicIssues(launch.key);
  return assessReadiness({ launch, issues, otherLaunches: launches });
}

export async function readinessCheck(payload) {
  try {
    const projectKey = payload.projectKey || payload.context?.jira?.projectKey;
    const epicKey = payload.epicKey || (payload.context?.jira?.issueType === 'Epic' ? payload.context.jira.issueKey : undefined);
    const r = await readiness(projectKey, epicKey);
    if (!r) return fail('No Launch Desk launches found. Create a launch plan first.');
    return { ok: true, report: formatReport(r), score: r.score, status: r.status };
  } catch (e) {
    console.error(e);
    return fail(`Readiness check failed: ${e.message}`);
  }
}

// ---- post-status -----------------------------------------------------------
export async function postStatus(payload, context) {
  try {
    const projectKey = payload.projectKey || payload.context?.jira?.projectKey;
    const r = await readiness(projectKey, payload.epicKey);
    if (!r) return fail('No Launch Desk launches found. Create a launch plan first.');
    const text = formatReport(r) + (payload.note ? `\n\nNote: ${payload.note}` : '');
    const spaceKey = payload.spaceKey;
    const spaceId = payload.context?.confluence?.spaceId;
    if ((payload.target || '').toLowerCase() === 'confluence' || spaceKey || spaceId) {
      if (!spaceKey && !spaceId) return fail('Which Confluence space key should I post the status page to?');
      const page = await createPage({
        spaceKey, spaceId, parentId: payload.parentPageId || payload.context?.confluence?.contentId,
        accountId: await accountIdOf(payload, context),
        title: `Launch status: ${r.launch.name} - ${r.today} ${new Date().toISOString().slice(11, 16)}Z`, text,
      });
      return { ok: true, message: `Status page created in Confluence.`, url: page.url, report: text };
    }
    await addComment(r.launch.key, text);
    return { ok: true, message: `Status posted as a comment on ${r.launch.key}.`, report: text };
  } catch (e) {
    console.error(e);
    return fail(`Could not post status: ${e.message}`);
  }
}

// ---- scheduled trigger: daily readiness check ------------------------------
// Runs as the app (no user). Comments on launches in the next 7 days that are not "On track".
// shortcut: Forge may rarely invoke a trigger twice, which would post a duplicate comment; dedupe by date if that shows up.
export async function dailyReadiness() {
  const today = toISO(Date.now());
  const launches = await launchEpics(null, true);
  for (const launch of upcomingLaunches(launches, today)) {
    try {
      const r = assessReadiness({ launch, issues: await epicIssues(launch.key, true), otherLaunches: launches, today });
      if (r.status !== 'On track') await addComment(launch.key, `Launch Desk daily check (automatic)\n${formatReport(r)}`, true);
    } catch (e) {
      console.error(`Daily check failed for ${launch.key}`, e);
    }
  }
}

// ---- Jira project page resolver ---------------------------------------------
const resolver = new Resolver();

resolver.define('getDashboard', async ({ context }) => {
  const projectKey = context.extension?.project?.key;
  const launches = (await launchEpics(null));
  const mine = launches.filter((l) => l.project === projectKey);
  const out = [];
  for (const l of mine) {
    const issues = await epicIssues(l.key);
    const r = assessReadiness({ launch: l, issues, otherLaunches: launches });
    out.push({ ...l, score: r.score, status: r.status, daysLeft: r.daysLeft, progress: r.progress, report: formatReport(r), issues });
  }
  return { projectKey, launches: out };
});

resolver.define('postStatus', async ({ payload, context }) =>
  postStatus({ projectKey: context.extension?.project?.key, epicKey: payload.epicKey }));

export const handler = resolver.getDefinitions();
