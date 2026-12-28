import { Button, Spinner } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { get, money, when, type ApiError, type Approval } from './api';
import { Problem } from './App';

export function Approvals({ go }: { go: (to: string) => void }) {
  const [rows, setRows] = useState<Approval[]>();
  const [problem, setProblem] = useState<string>();
  useEffect(() => { get<Approval[]>('/api/approvals').then(setRows, (e: ApiError) => setProblem(e.message)); }, []);
  return (
    <main>
      <h1>Approvals</h1>
      {problem && <Problem>{problem}</Problem>}
      {!rows ? !problem && <Spinner label="Loading" /> : rows.length === 0 ? <p>Nothing is waiting for you.</p> : (
        <ul className="list">
          {rows.map((r) => (
            <li key={r.billId} className="row between">
              <div className="stack">
                <strong>{r.projectName}</strong>
                <span className="muted">{r.customerName}. Prepared by {r.preparedBy}, {when(r.preparedAt)}</span>
                <span className="number">Bill {money(r.billAmount, r.currency)}, postpone {money(r.postponeAmount, r.currency)}, write off {money(r.writeOffAmount, r.currency)}</span>
              </div>
              <Button appearance="primary" aria-label={`Review ${r.projectName}`} onClick={() => go(`/bills/${r.billId}`)}>Review</Button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
