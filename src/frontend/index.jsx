import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Box, Button, DynamicTable, Heading, Inline, Lozenge, ProgressBar, SectionMessage, Spinner, Stack, Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

const tone = (s) => (s === 'On track' ? 'success' : s === 'At risk' ? 'moved' : 'removed');

function Launch({ l, onPosted }) {
  const [busy, setBusy] = useState(false);
  const rows = l.issues.map((i) => ({
    key: i.key,
    cells: [
      { content: i.due || '-' },
      { content: `${i.key} ${i.summary}` },
      { content: i.assignee || 'Unassigned' },
      { content: <Lozenge appearance={i.done ? 'success' : i.blocked ? 'removed' : i.due && i.due < l.today ? 'moved' : 'default'}>{i.done ? 'Done' : i.blocked ? 'Blocked' : i.status}</Lozenge> },
    ],
  }));
  const post = async () => {
    setBusy(true);
    const r = await invoke('postStatus', { epicKey: l.key });
    setBusy(false);
    onPosted(r.message);
  };
  return (
    <Stack space="space.150">
      <Inline space="space.100" alignBlock="center">
        <Heading size="medium">{l.name}</Heading>
        <Lozenge appearance={tone(l.status)}>{`${l.status} · ${l.score}/100`}</Lozenge>
        <Text>{`${l.key} · launch ${l.date} · ${l.daysLeft >= 0 ? l.daysLeft + ' days left' : 'launched'}`}</Text>
      </Inline>
      <ProgressBar value={l.progress.total ? l.progress.done / l.progress.total : 0} />
      <Text>{`${l.progress.done}/${l.progress.total} tasks done`}</Text>
      <DynamicTable
        head={{ cells: [{ key: 'd', content: 'Due' }, { key: 't', content: 'Task' }, { key: 'o', content: 'Owner' }, { key: 's', content: 'Status' }] }}
        rows={rows}
      />
      <SectionMessage appearance={tone(l.status) === 'success' ? 'success' : 'warning'} title="Readiness report">
        {l.report.split('\n').map((line, n) => <Text key={n}>{line}</Text>)}
      </SectionMessage>
      <Box>
        <Button isDisabled={busy} onClick={post}>{busy ? 'Posting…' : 'Post status to epic'}</Button>
      </Box>
    </Stack>
  );
}

function App() {
  const [data, setData] = useState(null);
  const [msg, setMsg] = useState(null);
  const load = () => invoke('getDashboard').then(setData).catch((e) => setMsg(e.message));
  useEffect(() => { load(); }, []);
  if (!data) return msg ? <SectionMessage appearance="error"><Text>{msg}</Text></SectionMessage> : <Spinner />;
  const today = new Date().toISOString().slice(0, 10);
  return (
    <Stack space="space.300">
      {msg && <SectionMessage appearance="information"><Text>{msg}</Text></SectionMessage>}
      {data.launches.length === 0 && (
        <SectionMessage title="No launches yet">
          <Text>Open Rovo chat, pick the Launch Desk agent and say: "Plan the Spring launch in project {data.projectKey} for 2027-03-15".</Text>
        </SectionMessage>
      )}
      {data.launches.map((l) => <Launch key={l.key} l={{ ...l, today }} onPosted={(m) => { setMsg(m); load(); }} />)}
    </Stack>
  );
}

ForgeReconciler.render(<React.StrictMode><App /></React.StrictMode>);
