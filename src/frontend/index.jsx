// Sprint Coach frontend (UI Kit 2 / @forge/react).
// One bundle serves both modules: the Jira project page shows sprint
// health, the Jira issue panel shows the quality score of one issue.
// The module is detected from the product context.
//
// NOTE (2026-11-27): @forge/react has NO `Table` component — only
// `DynamicTable`. Importing `Table` silently yields `undefined`, and
// rendering it throws during the data branch, unmounting the whole
// tree into a blank panel (v2.0.0 rendered only because the backend
// crashed first, so the error branch — which never touches a table —
// was the only branch that ran). Use DynamicTable below.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  DynamicTable,
  Heading,
  Inline,
  Lozenge,
  Spinner,
  Stack,
  Text,
  useProductContext,
} from '@forge/react';
import { invoke } from '@forge/bridge';

function riskAppearance(level) {
  if (level === 'high') return 'removed';
  if (level === 'medium') return 'moved';
  return 'success';
}

function scoreAppearance(score) {
  if (score >= 80) return 'success';
  if (score >= 50) return 'moved';
  return 'removed';
}

function scoreLabel(score) {
  if (score >= 80) return 'Ready';
  if (score >= 50) return 'Needs work';
  return 'Not ready';
}

// Error boundary: a render crash must show its message, never a blank panel.
class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }
  static getDerivedStateFromError(error) {
    return { error };
  }
  componentDidCatch(error) {
    this.setState({ error });
  }
  render() {
    if (this.state.error) {
      return (
        <Stack space="space.200">
          <Heading size="medium">Sprint Coach hit a display problem</Heading>
          <Text>{String(this.state.error.message || this.state.error)}</Text>
        </Stack>
      );
    }
    return this.props.children;
  }
}

function ProjectPage({ projectKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getSprintHealth', { projectKey });
      if (result.error) setError(result.error);
      else setData(result);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  if (loading) return <Spinner size="large" label="Loading sprint health…" />;
  if (error) {
    return (
      <Stack space="space.200">
        <Heading size="medium">Sprint Coach</Heading>
        <Text>Could not load the sprint: {error}</Text>
        <Button appearance="primary" onClick={load}>Try again</Button>
      </Stack>
    );
  }

  const sprintName = data.sprint ? data.sprint.name : 'Open sprints';
  // The backend returns these as arrays of issue keys (strings), not objects.
  const keyList = (items) => (items.length
    ? items.map((i) => (typeof i === 'string' ? i : i.key)).join(', ')
    : 'none');
  return (
    <Stack space="space.300">
      <Inline space="space.200" alignBlock="center">
        <Heading size="large">{sprintName} — Sprint Coach</Heading>
        <Button appearance="subtle" onClick={load}>Refresh</Button>
      </Inline>
      <Text>
        {data.done} of {data.total} issues done ({data.donePct}%) · {data.pointsDone} of {data.pointsTotal} points ({data.pointsPct}%)
      </Text>

      <Stack space="space.200">
        <Heading size="medium">Risks</Heading>
        <Stack space="space.100">
          {data.risks.map((risk, i) => (
            <Inline key={i} space="space.100" alignBlock="center">
              <Lozenge appearance={riskAppearance(risk.level)}>{risk.level}</Lozenge>
              <Text>{risk.text}</Text>
            </Inline>
          ))}
        </Stack>
      </Stack>

      <Stack space="space.200">
        <Heading size="medium">Workload — open issues per person</Heading>
        <DynamicTable
          head={{
            cells: [
              { key: 'assignee', content: 'Assignee' },
              { key: 'count', content: 'Open issues' },
              { key: 'points', content: 'Points' },
            ],
          }}
          rows={data.workload.map((row) => ({
            key: row.assignee,
            cells: [
              { key: 'assignee', content: row.assignee },
              { key: 'count', content: String(row.count) },
              { key: 'points', content: String(row.points) },
            ],
          }))}
          emptyView={<Text>No open work in this sprint.</Text>}
        />
      </Stack>

      <Stack space="space.200">
        <Heading size="medium">Needs attention</Heading>
        <Text>Unestimated: {data.unestimated.length ? data.unestimated.join(', ') : 'none'}</Text>
        <Text>Blocked: {keyList(data.blocked)}</Text>
        <Text>Stale (untouched 7+ days): {keyList(data.stale)}</Text>
        <Text>Added after sprint start: {keyList(data.scopeCreep)}</Text>
      </Stack>
    </Stack>
  );
}

function IssuePanel({ issueKey }) {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [notice, setNotice] = useState(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const result = await invoke('getIssueQuality', { issueKey });
      if (result.error) setError(result.error);
      else setData(result);
    } catch (e) {
      setError(e.message);
    }
    setLoading(false);
  };

  useEffect(() => { load(); }, []);

  const runAction = async (name, payload) => {
    setNotice(null);
    const result = await invoke(name, payload);
    if (result.error) setNotice(result.error);
    else {
      setNotice('Done.');
      await load();
    }
  };

  if (loading) return <Spinner size="medium" label="Scoring this issue…" />;
  if (error) return <Text>Could not score this issue: {error}</Text>;

  return (
    <Stack space="space.200">
      <Inline space="space.200" alignBlock="center">
        <Heading size="medium">Issue quality: {data.score}/100</Heading>
        <Lozenge appearance={scoreAppearance(data.score)}>{scoreLabel(data.score)}</Lozenge>
      </Inline>
      <Text>{data.summary}</Text>
      <DynamicTable
        head={{
          cells: [
            { key: 'check', content: 'Check' },
            { key: 'result', content: 'Result' },
          ],
        }}
        rows={data.checks.map((check) => ({
          key: check.key,
          cells: [
            { key: 'check', content: `${check.passed ? '✓' : '✗'} ${check.label}` },
            { key: 'result', content: check.detail },
          ],
        }))}
      />
      <Inline space="space.100">
        <Button appearance="primary" onClick={() => runAction('assignToMe', { issueKey })}>
          Assign to me
        </Button>
        <Button onClick={() => runAction('addLabel', { issueKey, label: 'needs-grooming' })}>
          Add “needs-grooming” label
        </Button>
      </Inline>
      {notice ? <Text>{notice}</Text> : null}
    </Stack>
  );
}

const App = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const projectKey = context?.extension?.project?.key;

  if (issueKey) return <IssuePanel issueKey={issueKey} />;
  if (projectKey) return <ProjectPage projectKey={projectKey} />;
  return <Text>Open Sprint Coach from a Jira project page or an issue.</Text>;
};

ForgeReconciler.render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
