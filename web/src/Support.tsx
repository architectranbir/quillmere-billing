import { useCallback, useEffect, useState } from 'react';
import { get, post, when, type Alert, type ApiError } from './api';
import type { Context } from './Assistant';
import { Loading, Message } from './ui';

const meaning: Record<string, [string, string]> = {
  PostingNeedsPerson: ['Bill without a clear answer from SAP', 'Look for the reference in SAP, then try again. The bill is only sent when SAP does not have it.'],
  AccrualNeedsPerson: ['Accrual without a clear answer from SAP', 'Look for the reference in SAP, then try again. The accrual is only sent when SAP does not have it.'],
  PostingIsLate: ['Bill is late', 'It is tried again by itself. Check that SAP can be reached.'],
  SyncIsLate: ['Data from SAP is late', 'Check that SAP can be reached and that sync-worker runs.'],
  ProjectLoadIsLate: ['Project takes too long to load', 'Check that SAP can be reached and that the project exists.'],
};

/** For support: what is stuck and what to do. No customers and no amounts. */
export function Support({ setContext }: { setContext: (c: Context) => void }) {
  const [alerts, setAlerts] = useState<Alert[]>();
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const load = useCallback(() => get<Alert[]>('/api/support/alerts').then(setAlerts, (e: ApiError) => setProblem(e.message)), []);
  useEffect(() => { void load(); const timer = setInterval(() => void load(), 15_000); return () => clearInterval(timer); }, [load]);
  useEffect(() => setContext({ title: 'Stuck work', ideas: ['Who can approve a bill?'] }), [setContext]);
  const again = async (reference: string) => {
    setProblem(undefined); setNote(undefined);
    try { await post('/api/support/try-again', { reference }); setNote(`${reference} is under way again.`); await load(); } catch (e) { setProblem((e as ApiError).message); }
  };
  return (
    <main>
      <div><h1>Stuck work</h1><p className="lead">What the system could not finish by itself. An alert closes when the problem is gone.</p></div>
      {problem && <Message kind="error">{problem}</Message>}
      {note && <Message kind="success">{note}</Message>}
      {!alerts ? !problem && <Loading>Loading</Loading> : alerts.length === 0 ? <div className="card empty">Nothing is stuck.</div> : (
        <ul className="card entries">
          {alerts.map((a) => (
            <li key={a.code + a.reference} className="stuck">
              <div className="what">
                <strong>{meaning[a.code]?.[0] ?? a.code}</strong><code>{a.reference}</code>
                <small>Since {when(a.openedAt)}{a.attempts ? `, ${a.attempts} tries` : ''}{a.message && `. ${a.message}`}</small>
                <p>{meaning[a.code]?.[1]}</p>
              </div>
              {a.status === 'Person' && <button className="second" aria-label={`Try ${a.reference} again`} onClick={() => again(a.reference)}>Try again</button>}
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
