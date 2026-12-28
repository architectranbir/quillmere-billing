import { Badge, Button, Spinner } from '@fluentui/react-components';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, get, money, post, when, type Project } from './api';
import { Problem } from './App';

export function Projects({ go }: { go: (to: string) => void }) {
  const [projects, setProjects] = useState<Project[]>();
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const alive = useRef(true);
  const fail = (e: ApiError) => { setOpening(undefined); setProblem(e.message); };

  const load = useCallback(() => get<Project[]>('/api/projects').then(setProjects, fail), []);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);

  const open = async (projectId: string) => {
    setOpening(projectId);
    setProblem(undefined);
    try {
      // A project that is not here yet is loaded in the background. Ask again until it is ready.
      for (let i = 0; i < 40 && alive.current; i++) {
        const { state } = await post<{ state: string }>(`/api/projects/${encodeURIComponent(projectId)}/open`);
        if (state === 'Ready') {
          const { billId } = await post<{ billId: number }>(`/api/projects/${encodeURIComponent(projectId)}/bill`);
          if (alive.current) go(`/bills/${billId}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (alive.current) fail(new ApiError(0, 'The project is taking longer than usual to load. Please try again in a few minutes.'));
    } catch (e) { fail(e as ApiError); }
  };

  return (
    <main>
      <h1>My projects</h1>
      {problem && <Problem>{problem}</Problem>}
      {!projects ? !problem && <Spinner label="Checking your projects" /> : projects.length === 0 ? <p>You have no projects in SAP at the moment.</p> : (
        <ul className="list">
          {projects.map((p) => (
            <li key={p.projectId} className="row between">
              <div className="stack">
                <div className="row"><strong>{p.projectName ?? p.projectId}</strong>{p.billStatus && <Status value={p.billStatus} />}</div>
                <span className="muted">{p.dataAsOf ? `${p.customerName}. Data as of ${when(p.dataAsOf)}` : 'New project. Its data is loaded when you open it.'}</span>
              </div>
              <div className="row">
                {p.dataAsOf && <span className="number">{money(p.openAmount, p.currency)} open</span>}
                {opening === p.projectId ? <Spinner size="tiny" label="Syncing project" /> : (
                  <Button disabled={!!opening} aria-label={`Open bill for ${p.projectName ?? p.projectId}`} onClick={() => open(p.projectId)}>Open bill</Button>
                )}
                {p.billId && (p.billStatus === 'Posted' || p.billStatus === 'Rejected') && <Button appearance="subtle" aria-label={`Last bill for ${p.projectName}`} onClick={() => go(`/bills/${p.billId}`)}>Last bill</Button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}

const look: Record<string, { color: 'informative' | 'warning' | 'success' | 'danger'; text: string }> = {
  Draft: { color: 'informative', text: 'Draft' },
  Submitted: { color: 'warning', text: 'Waiting for approval' },
  Returned: { color: 'danger', text: 'Returned for change' },
  Rejected: { color: 'danger', text: 'Rejected' },
  Approved: { color: 'warning', text: 'Approved, posting to SAP' },
  Refused: { color: 'danger', text: 'Refused by SAP' },
  Posted: { color: 'success', text: 'Posted to SAP' },
};

export function Status({ value }: { value: string }) {
  const s = look[value] ?? { color: 'informative' as const, text: value };
  return <Badge appearance="tint" color={s.color} data-testid="status">{s.text}</Badge>;
}
