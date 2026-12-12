# Launch Desk — a Rovo agent for marketing launches

Launch Desk turns a campaign brief into a dated Jira launch plan, keeps an eye on launch readiness, and writes status updates back to Jira or Confluence. It is a Forge app with:

![Launch Desk](.github/preview.png)

| Module | What it does |
|---|---|
| `rovo:agent` **Launch Desk** | Chat agent that plans launches, checks readiness and posts status |
| `action` **create-launch-plan** | Brief (chat text or Confluence page) → Jira epic + tasks with owners and due dates, worked back from the launch date |
| `action` **readiness-check** | Scores the launch 0–100; lists overdue, blocked, unassigned tasks, assets due soon with no file attached, and other launches within 3 days |
| `action` **post-status** | Posts the readiness summary as a comment on the launch epic, or as a new Confluence page |
| `rovo:mcp` | Exposes the same three actions as MCP tools (Preview) |
| `jira:projectPage` (UI Kit) | "Launch Desk" project page: timeline table, readiness score, progress and a "Post status" button |

All Jira/Confluence calls run with `api.asUser()`, so users only see and change what their own permissions allow.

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

## Project layout

```
manifest.yml            agent, actions, MCP, project page, scopes
src/index.js            action handlers + UI resolver
src/atlassian.js        Jira / Confluence REST calls (asUser)
src/lib/plan.js         planning, date parsing, readiness scoring (pure)
src/frontend/index.jsx  UI Kit project page
test/plan.test.js       node --test unit tests
```

## License

MIT
