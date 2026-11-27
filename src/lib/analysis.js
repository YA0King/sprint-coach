// Pure analysis logic for Sprint Coach. No Forge imports here so the
// functions can be unit-tested with plain Node and reused by the UI
// resolvers and the MCP action functions alike.

export const STALE_DAYS = 7;

// Jira custom field ids vary per site; story points is usually
// customfield_10016 and the sprint field customfield_10020.
const STORY_POINTS_FIELDS = ['customfield_10016', 'customfield_10005'];
const SPRINT_FIELDS = ['customfield_10020', 'customfield_10007'];

function field(issue, names) {
  const fields = issue.fields || {};
  for (const name of names) {
    if (fields[name] !== undefined && fields[name] !== null) return fields[name];
  }
  return undefined;
}

export function storyPoints(issue) {
  const value = field(issue, STORY_POINTS_FIELDS);
  return typeof value === 'number' ? value : null;
}

export function sprintOf(issue) {
  const value = field(issue, SPRINT_FIELDS);
  if (Array.isArray(value)) {
    return value.find((s) => s && s.state === 'active') || value[value.length - 1] || null;
  }
  return null;
}

export function isDone(issue) {
  const status = issue.fields?.status;
  return status?.statusCategory?.key === 'done';
}

export function isBlocked(issue) {
  const statusName = (issue.fields?.status?.name || '').toLowerCase();
  if (statusName.includes('blocked')) return true;
  const links = issue.fields?.issuelinks || [];
  return links.some((link) => {
    const inward = link.inwardIssue;
    const typeName = (link.type?.inward || '').toLowerCase();
    return inward && (typeName.includes('blocked by') || typeName.includes('is blocked'));
  });
}

export function isStale(issue, now = new Date()) {
  if (isDone(issue)) return false;
  const updated = issue.fields?.updated;
  if (!updated) return false;
  const ageMs = now.getTime() - new Date(updated).getTime();
  return ageMs > STALE_DAYS * 24 * 60 * 60 * 1000;
}

export function hasAcceptanceCriteria(issue) {
  const desc = issue.fields?.description;
  const text = typeof desc === 'string'
    ? desc
    : (desc?.content || []).map((b) => (b.content || []).map((n) => n.text || '').join('')).join(' ');
  return /acceptance criteria/i.test(text || '');
}

export function descriptionText(issue) {
  const desc = issue.fields?.description;
  if (typeof desc === 'string') return desc;
  if (desc && Array.isArray(desc.content)) {
    return desc.content.map((b) => (b.content || []).map((n) => n.text || '').join('')).join(' ');
  }
  return '';
}

/**
 * Score one issue on readiness. Returns { score, max, checks }.
 * Each check: { key, label, passed, detail }.
 */
export function scoreIssue(issue) {
  const fields = issue.fields || {};
  const checks = [];
  const desc = descriptionText(issue);

  checks.push({
    key: 'description',
    label: 'Has a description',
    passed: desc.trim().length > 0,
    detail: desc.trim().length > 0 ? `${desc.trim().length} characters` : 'Empty — nobody can tell what to build',
  });
  checks.push({
    key: 'acceptance',
    label: 'Acceptance criteria written down',
    passed: hasAcceptanceCriteria(issue),
    detail: hasAcceptanceCriteria(issue)
      ? 'Found in the description'
      : 'No "acceptance criteria" in the description',
  });
  checks.push({
    key: 'points',
    label: 'Story points estimated',
    passed: storyPoints(issue) !== null,
    detail: storyPoints(issue) !== null ? `${storyPoints(issue)} points` : 'Not estimated',
  });
  checks.push({
    key: 'assignee',
    label: 'Assignee set',
    passed: Boolean(fields.assignee),
    detail: fields.assignee ? fields.assignee.displayName : 'Unassigned',
  });
  checks.push({
    key: 'priority',
    label: 'Priority set',
    passed: Boolean(fields.priority?.name),
    detail: fields.priority?.name || 'No priority',
  });
  checks.push({
    key: 'labels',
    label: 'Labels added',
    passed: (fields.labels || []).length > 0,
    detail: (fields.labels || []).length > 0 ? fields.labels.join(', ') : 'No labels',
  });
  const links = fields.issuelinks || [];
  const subtasks = fields.subtasks || [];
  checks.push({
    key: 'links',
    label: 'Linked work or subtasks',
    passed: links.length > 0 || subtasks.length > 0,
    detail: `${links.length} links, ${subtasks.length} subtasks`,
  });
  checks.push({
    key: 'duedate',
    label: 'Due date set',
    passed: Boolean(fields.duedate),
    detail: fields.duedate || 'No due date',
  });

  const passed = checks.filter((c) => c.passed).length;
  const score = Math.round((passed / checks.length) * 100);
  return { score, max: 100, passed, total: checks.length, checks };
}

/**
 * Analyse a list of issues from the open sprint(s).
 * Returns a plain JSON summary for the UI and the MCP tools.
 */
export function analyzeSprint(issues, now = new Date()) {
  const list = Array.isArray(issues) ? issues : [];
  const done = list.filter(isDone);
  const open = list.filter((i) => !isDone(i));
  const unestimated = open.filter((i) => storyPoints(i) === null);
  const blocked = open.filter(isBlocked);
  const stale = open.filter((i) => isStale(i, now));

  const sprint = list.map(sprintOf).find(Boolean) || null;
  const sprintStart = sprint?.startDate ? new Date(sprint.startDate) : null;
  const scopeCreep = sprintStart
    ? open.filter((i) => i.fields?.created && new Date(i.fields.created) > sprintStart)
    : [];

  const pointsTotal = list.reduce((sum, i) => sum + (storyPoints(i) || 0), 0);
  const pointsDone = done.reduce((sum, i) => sum + (storyPoints(i) || 0), 0);

  const workloadMap = new Map();
  for (const issue of open) {
    const name = issue.fields?.assignee?.displayName || 'Unassigned';
    const entry = workloadMap.get(name) || { assignee: name, count: 0, points: 0 };
    entry.count += 1;
    entry.points += storyPoints(issue) || 0;
    workloadMap.set(name, entry);
  }
  const workload = [...workloadMap.values()].sort((a, b) => b.count - a.count);

  const byStatus = {};
  for (const issue of list) {
    const name = issue.fields?.status?.name || 'Unknown';
    byStatus[name] = (byStatus[name] || 0) + 1;
  }

  const risks = [];
  if (blocked.length > 0) {
    risks.push({ level: 'high', text: `${blocked.length} blocked issue${blocked.length === 1 ? '' : 's'} need unblocking` });
  }
  if (unestimated.length > 0) {
    risks.push({ level: 'medium', text: `${unestimated.length} open issue${unestimated.length === 1 ? '' : 's'} have no estimate` });
  }
  if (stale.length > 0) {
    risks.push({ level: 'medium', text: `${stale.length} issue${stale.length === 1 ? '' : 's'} untouched for over ${STALE_DAYS} days` });
  }
  if (scopeCreep.length > 0) {
    risks.push({ level: 'medium', text: `${scopeCreep.length} issue${scopeCreep.length === 1 ? '' : 's'} added after the sprint started` });
  }
  if (workload.length > 0) {
    const top = workload[0];
    const avg = open.length / workload.length;
    if (top.count >= Math.max(3, Math.ceil(avg * 2))) {
      risks.push({ level: 'medium', text: `${top.assignee} carries ${top.count} open issues, about ${Math.round(top.count / Math.max(avg, 1))}x the team average` });
    }
  }
  if (list.length > 0 && done.length === list.length) {
    risks.push({ level: 'low', text: 'Everything is done — nice sprint.' });
  }
  if (risks.length === 0) {
    risks.push({ level: 'low', text: 'No major risks detected in this sprint.' });
  }

  return {
    sprint: sprint ? { name: sprint.name, state: sprint.state, startDate: sprint.startDate, endDate: sprint.endDate, goal: sprint.goal || null } : null,
    total: list.length,
    done: done.length,
    open: open.length,
    donePct: list.length ? Math.round((done.length / list.length) * 100) : 0,
    pointsTotal,
    pointsDone,
    pointsPct: pointsTotal ? Math.round((pointsDone / pointsTotal) * 100) : 0,
    unestimated: unestimated.map((i) => i.key),
    blocked: blocked.map((i) => i.key),
    stale: stale.map((i) => i.key),
    scopeCreep: scopeCreep.map((i) => i.key),
    workload,
    byStatus,
    risks,
  };
}
