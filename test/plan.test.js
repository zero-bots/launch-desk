import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPlan, findDate, findOwners, assessReadiness, formatReport, stripHTML, addDays, upcomingLaunches } from '../src/lib/plan.js';

test('findDate understands common formats', () => {
  assert.equal(findDate('Launch date: 2027-03-15.'), '2027-03-15');
  assert.equal(findDate('We go live March 15, 2027'), '2027-03-15');
  assert.equal(findDate('go live on 15 Mar 2027'), '2027-03-15');
  assert.equal(findDate('date 15/03/2027'), '2027-03-15');
  assert.equal(findDate('no date here'), null);
});

test('findOwners reads role lines', () => {
  const o = findOwners('Owners:\n- Design: Alice Nguyen\n- Content - Bob\nLaunch date: 2027-03-15');
  assert.equal(o.design, 'Alice Nguyen');
  assert.equal(o.content, 'Bob');
});

test('buildPlan works back from launch date and adds channel tasks from the brief', () => {
  const p = buildPlan({ launchName: 'Spring Promo', launchDate: '2027-03-15', brief: 'We will run a webinar and paid ads.\nDesign: Alice', today: '2027-01-01' });
  const titles = p.tasks.map((t) => t.title);
  assert.ok(titles.includes('Set up webinar / event registration'));
  assert.ok(titles.includes('Set up paid campaigns'));
  assert.ok(!titles.includes('Press release & media outreach'));
  assert.equal(p.tasks.find((t) => t.offset === 0).due, '2027-03-15');
  assert.equal(p.tasks.find((t) => t.offset === -21).due, '2027-02-22');
  assert.equal(p.tasks.find((t) => t.role === 'Design').owner, 'Alice');
  assert.equal(p.compressedCount, 0);
  assert.equal(p.label, 'launch-spring-promo');
  // sorted by due date
  assert.deepEqual(p.tasks.map((t) => t.due), [...p.tasks.map((t) => t.due)].sort());
});

test('buildPlan compresses past-due tasks to today', () => {
  const p = buildPlan({ launchName: 'X', launchDate: '2027-01-10', today: '2027-01-05' });
  assert.ok(p.tasks.every((t) => t.due >= '2027-01-05'));
  assert.ok(p.compressedCount > 0);
});

test('buildPlan validates input', () => {
  assert.throws(() => buildPlan({ launchName: 'X', launchDate: 'soon' }));
  assert.throws(() => buildPlan({ launchDate: '2027-01-01' }));
});

test('assessReadiness flags risks and scores them', () => {
  const today = '2027-03-10';
  const issues = [
    { key: 'M-2', summary: 'Blog', due: '2027-03-01', done: false, assignee: 'Bob', blocked: false, asset: true, attachments: 0 },
    { key: 'M-3', summary: 'Visuals', due: '2027-03-12', done: false, assignee: null, blocked: true, asset: true, attachments: 0 },
    { key: 'M-4', summary: 'Positioning', due: '2027-02-20', done: true, assignee: 'Ann', blocked: false },
  ];
  const r = assessReadiness({
    launch: { key: 'M-1', name: 'Spring', date: '2027-03-15' },
    issues,
    otherLaunches: [{ key: 'M-1', name: 'Spring', date: '2027-03-15' }, { key: 'S-9', name: 'Sales kickoff', date: '2027-03-17' }, { key: 'S-10', name: 'Far', date: '2027-04-30' }],
    today,
  });
  assert.deepEqual(r.overdue.map((i) => i.key), ['M-2']);
  assert.deepEqual(r.blocked.map((i) => i.key), ['M-3']);
  assert.deepEqual(r.unassigned.map((i) => i.key), ['M-3']);
  assert.deepEqual(r.missingAssets.map((i) => i.key), ['M-2', 'M-3']);
  assert.deepEqual(r.conflicts.map((c) => c.key), ['S-9']);
  assert.equal(r.daysLeft, 5);
  assert.ok(r.score < 80 && r.score >= 0);
  const text = formatReport(r);
  assert.match(text, /Overdue \(1\)/);
  assert.match(text, /Sales kickoff/);
});

test('healthy launch is on track', () => {
  const r = assessReadiness({
    launch: { key: 'M-1', name: 'Q', date: addDays('2027-01-01', 30) },
    issues: [{ key: 'M-2', summary: 'a', due: '2027-01-20', done: false, assignee: 'A', blocked: false }],
    today: '2027-01-01',
  });
  assert.equal(r.score, 100);
  assert.equal(r.status, 'On track');
  assert.match(formatReport(r), /No risks found/);
});

test('stripHTML keeps line structure', () => {
  assert.equal(stripHTML('<h1>Brief</h1><p>Launch &amp; grow</p><ul><li>Design: A</li></ul>'), 'Brief\nLaunch & grow\nDesign: A');
});

test('upcomingLaunches keeps launches from today to 7 days ahead', () => {
  const launches = [
    { key: 'A', date: '2027-03-09' },
    { key: 'B', date: '2027-03-10' },
    { key: 'C', date: '2027-03-17' },
    { key: 'D', date: '2027-03-18' },
    { key: 'E', date: null },
  ];
  assert.deepEqual(upcomingLaunches(launches, '2027-03-10').map((l) => l.key), ['B', 'C']);
});
