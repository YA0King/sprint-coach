// Backend for Sprint Coach: Jira reads/writes plus the resolver
// definitions used by the UI (invoke) and the plain action functions
// exposed to Rovo agents through the rovo:mcp module.
//
// NOTE: only NAMED imports from the @forge/* packages. The default
// import of @forge/resolver (new Resolver()) breaks in the deployed
// webpack bundle — at load time the runtime resolves it to the module
// namespace object, so every invoke fails with
// "out_namespaceObject is not a constructor" (forge logs, 2026-11-27).
// makeResolver / asApp / asUser / route are plain named exports and
// do not go through that interop path.
import { makeResolver } from '@forge/resolver';
import { asApp, asUser, route } from '@forge/api';
import { analyzeSprint, scoreIssue } from './lib/analysis.js';

const ISSUE_FIELDS = [
  'summary', 'status', 'assignee', 'created', 'updated', 'priority',
  'labels', 'issuetype', 'subtasks', 'issuelinks', 'duedate',
  'description', 'customfield_10016', 'customfield_10020',
];

// The Story Points custom-field ID varies per site (this demo site
// does not use customfield_10016/10005). Resolve it from the field
// list once, then request it and normalise it onto customfield_10016
// so the analysis helpers (which check 10016, then 10005) see it.
let storyPointsFieldId = null;
async function resolveStoryPointsFieldId() {
  if (storyPointsFieldId) return storyPointsFieldId;
  storyPointsFieldId = 'customfield_10016';
  try {
    const res = await asApp().requestJira(route`/rest/api/3/field`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const fields = await res.json();
      const match = (fields || []).find(
        (f) => f && typeof f.name === 'string'
          && f.name.toLowerCase().includes('story point'),
      );
      if (match?.id) storyPointsFieldId = match.id;
    }
  } catch {
    // Fall back to the default field id.
  }
  return storyPointsFieldId;
}

async function issueFields() {
  const sp = await resolveStoryPointsFieldId();
  return [...new Set([...ISSUE_FIELDS, sp])];
}

function normalizeStoryPoints(issues) {
  const sp = storyPointsFieldId;
  if (!sp || sp === 'customfield_10016') return issues;
  for (const issue of issues) {
    if (issue?.fields && issue.fields[sp] != null) {
      issue.fields.customfield_10016 = issue.fields[sp];
    }
  }
  return issues;
}

async function searchIssues(jql) {
  const fields = await issueFields();
  const res = await asApp().requestJira(route`/rest/api/3/search/jql`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ jql, maxResults: 100, fields }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Jira search failed (${res.status}): ${text.slice(0, 300)}`);
  }
  const data = await res.json();
  return normalizeStoryPoints(data.issues || []);
}

async function fetchIssue(issueKey) {
  const fields = await issueFields();
  const res = await asApp().requestJira(
    route`/rest/api/3/issue/${issueKey}?fields=${fields.join(',')}`,
    { headers: { Accept: 'application/json' } },
  );
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Could not load ${issueKey} (${res.status}): ${text.slice(0, 300)}`);
  }
  const issue = await res.json();
  normalizeStoryPoints([issue]);
  return issue;
}

async function fetchSprintHealth(projectKey) {
  const jql = projectKey
    ? `project = ${projectKey} AND sprint in openSprints()`
    : 'sprint in openSprints()';
  const issues = await searchIssues(jql);
  return analyzeSprint(issues);
}

async function fetchIssueQuality(issueKey) {
  const issue = await fetchIssue(issueKey);
  const result = scoreIssue(issue);
  return {
    key: issue.key,
    summary: issue.fields?.summary || '',
    status: issue.fields?.status?.name || '',
    assignee: issue.fields?.assignee?.displayName || null,
    ...result,
  };
}

// ---- Resolvers used by the UI (invoke) ----
export const handler = makeResolver({
  getSprintHealth: async ({ payload }) => {
    try {
      return await fetchSprintHealth(payload?.projectKey);
    } catch (error) {
      return { error: error.message };
    }
  },

  getIssueQuality: async ({ payload }) => {
    try {
      if (!payload?.issueKey) return { error: 'No issue key was provided.' };
      return await fetchIssueQuality(payload.issueKey);
    } catch (error) {
      return { error: error.message };
    }
  },

  assignToMe: async ({ payload }) => {
    try {
      const me = await asUser().requestJira(route`/rest/api/3/myself`, {
        headers: { Accept: 'application/json' },
      });
      if (!me.ok) throw new Error(`Could not read the current user (${me.status}).`);
      const { accountId } = await me.json();
      const res = await asUser().requestJira(route`/rest/api/3/issue/${payload.issueKey}/assignee`, {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ accountId }),
      });
      if (!res.ok) throw new Error(`Assign failed (${res.status}).`);
      return { ok: true };
    } catch (error) {
      return { error: error.message };
    }
  },

  addLabel: async ({ payload }) => {
    try {
      const issue = await fetchIssue(payload.issueKey);
      const labels = [...(issue.fields?.labels || [])];
      if (!labels.includes(payload.label)) labels.push(payload.label);
      const res = await asUser().requestJira(route`/rest/api/3/issue/${payload.issueKey}`, {
        method: 'PUT',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { labels } }),
      });
      if (!res.ok) throw new Error(`Adding the label failed (${res.status}).`);
      return { ok: true, labels };
    } catch (error) {
      return { error: error.message };
    }
  },
});

// ---- Plain action functions exposed as MCP tools ----
export async function getSprintHealth(payload) {
  try {
    return await fetchSprintHealth(payload?.projectKey);
  } catch (error) {
    return { error: error.message };
  }
}

export async function getIssueQuality(payload) {
  try {
    if (!payload?.issueKey) return { error: 'issueKey is required.' };
    return await fetchIssueQuality(payload.issueKey);
  } catch (error) {
    return { error: error.message };
  }
}
