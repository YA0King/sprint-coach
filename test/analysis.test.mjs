// Unit tests for the pure analysis logic (no Forge APIs needed).
import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeSprint, scoreIssue, isBlocked, isStale } from '../src/lib/analysis.js';

const daysAgo = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000).toISOString();
const daysAhead = (n) => new Date(Date.now() + n * 24 * 60 * 60 * 1000).toISOString();

function makeIssue(overrides = {}) {
  const { key = 'SCRUM-1', ...fieldOverrides } = overrides;
  return {
    key,
    fields: {
      summary: 'Test issue',
      status: { name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      assignee: { displayName: 'Ada' },
      created: daysAgo(10),
      updated: daysAgo(1),
      priority: { name: 'High' },
      labels: ['backend'],
      issuetype: { name: 'Story' },
      subtasks: [],
      issuelinks: [],
      duedate: '2026-12-01',
      description: 'Build the thing.\nAcceptance criteria: it works.',
      customfield_10016: 5,
      customfield_10020: [{
        id: 1, name: 'Sprint 12', state: 'active',
        startDate: daysAgo(5), endDate: daysAhead(9), goal: 'Ship it',
      }],
      ...fieldOverrides,
    },
  };
}

test('a complete issue scores 100', () => {
  const result = scoreIssue(makeIssue({ subtasks: [{ key: 'SCRUM-1-1' }] }));
  assert.equal(result.score, 100);
  assert.equal(result.passed, 8);
});

test('an empty issue scores 0 and lists every gap', () => {
  const result = scoreIssue(makeIssue({
    description: '',
    assignee: null,
    priority: null,
    labels: [],
    duedate: null,
    customfield_10016: null,
  }));
  assert.equal(result.score, 0);
  assert.equal(result.checks.filter((c) => !c.passed).length, 8);
});

test('acceptance criteria detection is case-insensitive', () => {
  const result = scoreIssue(makeIssue({ description: 'ACCEPTANCE CRITERIA: done when green.' }));
  assert.equal(result.checks.find((c) => c.key === 'acceptance').passed, true);
});

test('blocked detection reads issue links', () => {
  const issue = makeIssue({
    issuelinks: [{ type: { inward: 'is blocked by' }, inwardIssue: { key: 'SCRUM-2' } }],
  });
  assert.equal(isBlocked(issue), true);
  assert.equal(isBlocked(makeIssue()), false);
});

test('stale detection ignores done issues', () => {
  const old = makeIssue({ updated: daysAgo(10) });
  assert.equal(isStale(old), true);
  const oldDone = makeIssue({
    updated: daysAgo(10),
    status: { name: 'Done', statusCategory: { key: 'done' } },
  });
  assert.equal(isStale(oldDone), false);
});

test('sprint analysis aggregates counts, points and risks', () => {
  const done = makeIssue({
    key: 'SCRUM-1',
    status: { name: 'Done', statusCategory: { key: 'done' } },
  });
  const blocked = makeIssue({
    key: 'SCRUM-2',
    issuelinks: [{ type: { inward: 'is blocked by' }, inwardIssue: { key: 'SCRUM-9' } }],
  });
  const unestimated = makeIssue({ key: 'SCRUM-3', customfield_10016: null });
  const stale = makeIssue({ key: 'SCRUM-4', updated: daysAgo(10) });
  const late = makeIssue({ key: 'SCRUM-5', created: daysAgo(2) }); // after sprint start (5 days ago)
  const summary = analyzeSprint([done, blocked, unestimated, stale, late]);

  assert.equal(summary.total, 5);
  assert.equal(summary.done, 1);
  assert.equal(summary.donePct, 20);
  assert.equal(summary.pointsTotal, 20);
  assert.equal(summary.pointsDone, 5);
  assert.deepEqual(summary.blocked, ['SCRUM-2']);
  assert.deepEqual(summary.unestimated, ['SCRUM-3']);
  assert.deepEqual(summary.stale, ['SCRUM-4']);
  assert.deepEqual(summary.scopeCreep, ['SCRUM-5']);
  assert.equal(summary.workload[0].assignee, 'Ada');
  assert.equal(summary.workload[0].count, 4);
  assert.ok(summary.risks.some((r) => r.level === 'high'));
  assert.equal(summary.sprint.name, 'Sprint 12');
});

test('empty sprint does not crash', () => {
  const summary = analyzeSprint([]);
  assert.equal(summary.total, 0);
  assert.equal(summary.donePct, 0);
  assert.equal(summary.risks.length, 1);
});
