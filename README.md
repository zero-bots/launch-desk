<img src="docs/assets/logo-512.png" width="96" alt="Launch Desk logo">

# Launch Desk — a Rovo agent for marketing launches

Launch Desk turns a campaign brief into a dated Jira launch plan, keeps an eye on launch readiness, and writes status updates back to Jira or Confluence. It is a Forge app with:

![Launch Desk](.github/preview.png)

**Runs on Atlassian:** `forge eligibility` reports the deployed production version as eligible for the Runs on Atlassian program. The app has no egress, no remote backend and no external storage; all data stays in Jira and Confluence.

## Judge in 60 seconds

1. **Plan:** in Rovo chat → Agents → **Launch Desk**: *"Plan a launch in project LAUNCH called "Spring Promo", launch date 2027-03-15. Brief: webinar, paid ads, press. Design: &lt;your name&gt;."* → one epic plus dated, owned tasks.
2. **Check:** *"Are we ready to launch?"* → score 0–100, status, and the named issues behind every lost point.
3. **Report:** *"Post a status update"* → comment on the epic (or *"…to Confluence space LD"* → new page).
4. **Watch:** a daily scheduled trigger re-checks launches in the next 7 days and comments on the epic when one is not on track, with no prompt needed.
5. **See:** Jira project sidebar → **Launch Desk** page (timeline, score, "Post status" button). The same three actions are MCP tools for external AI clients (see below).

| Module | What it does |
|---|---|
| `rovo:agent` **Launch Desk** | Chat agent that plans launches, checks readiness and posts status |
| `action` **create-launch-plan** | Brief (chat text or Confluence page) → Jira epic + tasks with owners and due dates, worked back from the launch date |
| `action` **readiness-check** | Scores the launch 0–100; lists overdue, blocked, unassigned tasks, assets due soon with no file attached, and other launches within 3 days |
| `action` **post-status** | Posts the readiness summary as a comment on the launch epic, or as a new Confluence page |
| `rovo:mcp` | Exposes the same three actions as MCP tools (Preview) |
| `scheduledTrigger` (daily) | Checks launches due in the next 7 days and comments on the epic of any launch that is not "On track" |
| `jira:projectPage` (UI Kit) | "Launch Desk" project page: timeline table, readiness score, progress and a "Post status" button |

Chat, MCP and page calls to Jira run with `api.asUser()`, so users only see and change what their own permissions allow. The daily check has no user, so it reads launches and posts its comment as the app.

## Use the tools from an external MCP client

The `rovo:mcp` module (Forge Preview) exposes `create-launch-plan`, `readiness-check` and `post-status` through Atlassian's MCP gateway:

1. A site or org admin turns exposure on: Atlassian Administration → **Apps → Sites → *your site* → Connected apps** → Launch Desk → app details → turn on the tools.
2. In any MCP client that supports remote servers with OAuth, add the server URL `https://mcp.atlassian.com/forge/e598b259-23b3-4598-9ffb-3f09bd677a52` (the UUID is the app id from `manifest.yml`; use your own if you registered your own copy).
3. Sign in, pick the site, review the scopes and tools, and approve. Tools then run with your own Jira and Confluence permissions on that site.

## How the plan is built

`src/lib/plan.js` (pure, unit-tested) holds the playbook:

* 10 core tasks from positioning (T‑21) to the post-launch report (T+7). Asset tasks (blog, visuals, landing page, email, enablement) get the `ld-asset` label.
* Extra tasks are added when the brief mentions a channel: webinar/event, press, video, partners, paid ads, influencers, localization.
* Owners come from brief lines such as `Design: Alice` or `Content - Bob` and are matched to Jira users; anything else is assigned to the requester.
* Tasks whose ideal date has already passed are pulled to today and reported as "compressed".
* The launch date is read from the input or found in the brief (`2027-03-15`, `March 15, 2027`, `15 Mar 2027`, `15/03/2027`).

Readiness score: start at 100, minus overdue (10 each, max 40), blocked (10, max 20), unassigned (3, max 15), assets due within 3 days with no attachment (5, max 15), launches within ±3 days (5, max 10), and a behind-schedule penalty in the last 21 days. ≥80 On track, ≥50 At risk, else Off track. "Blocked" = status name contains "block", label `blocked`, the Flagged field, or an open "is blocked by" link.

Launches are found by label (`launch-desk` + `ld-epic`), so there is no extra storage and the data stays in Jira.

## Setup

Requirements: Node.js 22 or 24, Forge CLI (`npm i -g @forge/cli`), an Atlassian Cloud site with Jira, Confluence and Rovo.

```bash
npm install
npm test             # unit tests for the planning + scoring logic
forge login
forge register       # first time only, creates your own app id
forge deploy
forge install --product jira        # choose your site
forge install --product confluence  # same site, for brief pages / status pages
```

## Testing instructions (for judges)

1. Install with the link from the submission (Jira + Confluence on the same site). Rovo must be enabled on the site.
2. In Jira, open the **LAUNCH** demo project (or any project with Epic and Task types).
3. Open Rovo chat → **Agents** → **Launch Desk** and send:

   > Plan a launch in project LAUNCH called "Spring Promo", launch date 2027-03-15. Brief: we run a webinar, paid ads and a press release. Design: <your name>.

   Expected: one epic "Launch: Spring Promo" and ~13 tasks with due dates from 2027‑02‑22 to 2027‑03‑22.
4. Ask: **"Are we ready to launch?"** → score, status and risks (move a task's due date into the past or leave one unassigned to see it change).
5. Ask: **"Post a status update"** → a comment appears on the epic. Ask **"Post the status to Confluence space LD"** → a new page.
6. Open the Jira project sidebar → **Launch Desk** page to see the timeline, score and the "Post status to epic" button.
7. Brief from Confluence: open a Confluence page that contains a brief (with a date), open Rovo chat there and say "Turn this brief into a launch plan in project LAUNCH".

## Roadmap

* Teamwork Graph: show related work (linked pages, designs, other teams' issues) in the readiness report, or publish launches with a `graph:connector`. Not in this version because it needs new scopes, which means a major version that every existing install has to approve again.
* Custom playbooks per team (editable task templates and offsets) in Forge storage.
* Cross-project launch calendar for marketing leads.

## Project layout

```
manifest.yml            agent, actions, MCP, project page, scopes
src/index.js            action handlers, daily trigger, UI resolver
src/atlassian.js        Jira / Confluence REST calls (asUser)
src/lib/plan.js         planning, date parsing, readiness scoring (pure)
src/frontend/index.jsx  UI Kit project page
test/plan.test.js       node --test unit tests
```

## License

MIT
