import { Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { count, day, daysSince, get, money, type ApiError, type Approval } from './api';
import type { Context } from './Assistant';
import { Loading, Message, Status } from './ui';

const LATE = 5;

export function Approvals({ go, setContext }: { go: (to: string) => void; setContext: (c: Context) => void }) {
  const [all, setAll] = useState<Approval[]>();
  const [problem, setProblem] = useState<string>();
  const [tab, setTab] = useState<'waiting' | 'mine' | 'all'>('waiting');
  const [text, setText] = useState('');
  const [sort, setSort] = useState('oldest');
  useEffect(() => { get<Approval[]>('/api/approvals').then(setAll, (e: ApiError) => setProblem(e.message)); }, []);
  useEffect(() => setContext({ title: 'Approvals', ideas: ['What should I look for in a reason for a write-off?', 'What is the difference between return and reject?', 'Who can approve a bill?'] }), [setContext]);

  if (!all) return <main>{problem ? <Message kind="error">{problem}</Message> : <Loading>Loading</Loading>}</main>;
  const waiting = all.filter((a) => a.status === 'Submitted');
  const sets = { waiting, mine: all.filter((a) => a.decidedByMe), all };
  const rows = sets[tab].filter((a) => `${a.projectName} ${a.projectId} ${a.customerName} ${a.requestedBy}`.toLowerCase().includes(text.trim().toLowerCase()))
    .toSorted((a, b) => (sort === 'largest' ? b.writeOffAmount - a.writeOffAmount : a.requestedAt.localeCompare(b.requestedAt)));
  const late = waiting.filter((a) => daysSince(a.requestedAt) > LATE);
  const over = waiting.filter((a) => a.writeOffAmount > a.writeOffLimit);
  const sum = (list: Approval[], key: 'billAmount' | 'writeOffAmount') => {
    const by = list.reduce<Record<string, number>>((t, a) => ({ ...t, [a.currency]: (t[a.currency] ?? 0) + a[key] }), {});
    return Object.entries(by).map(([c, n]) => money(n, c)).join(' and ') || money(0, null);
  };
  return (
    <main>
      <div><h1>Approvals</h1><p className="lead">These bills crossed a limit, so Finance decides. They do not go to SAP before you approve them.</p></div>
      <dl className="stats card-row">
        <div><dt>Waiting for me</dt><dd>{waiting.length}</dd><dd className="sub">{sum(waiting, 'billAmount')} to bill</dd></div>
        <div><dt>Waiting over {LATE} days</dt><dd className={late.length ? 'bad' : undefined}>{late.length}</dd><dd className="sub">{waiting[0] && daysSince(waiting[0].requestedAt) ? `Longest: ${count(daysSince(waiting[0].requestedAt), 'day')}` : waiting[0] ? 'All came in today' : 'Nothing is waiting'}</dd></div>
        <div><dt>Write-offs</dt><dd>{sum(waiting, 'writeOffAmount')}</dd><dd className="sub">In the waiting bills</dd></div>
        <div><dt>Above the limit</dt><dd className={over.length ? 'bad' : undefined}>{over.length}</dd><dd className="sub">{over.length ? 'Look at the reasons first' : 'All write-offs are inside the limits'}</dd></div>
      </dl>
      <div className="tabs" role="group" aria-label="Show">
        {([['waiting', 'Waiting for me'], ['mine', 'Decided by me'], ['all', 'All']] as const).map(([key, label]) => <button key={key} aria-pressed={tab === key} onClick={() => setTab(key)}>{label} <span>{sets[key].length}</span></button>)}
      </div>
      <div className="filters">
        <label className="grow">Search<span className="search"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Customer, project or person" value={text} onChange={(e) => setText(e.target.value)} /></span></label>
        <label>Sort by<select value={sort} onChange={(e) => setSort(e.target.value)}><option value="oldest">Longest waiting</option><option value="largest">Largest write-off</option></select></label>
      </div>
      {rows.length === 0 ? <div className="card empty">{tab === 'waiting' && !text ? 'Nothing is waiting for you.' : 'Nothing to show here.'}</div> : (
        <table className="card rows">
          <thead><tr><th>Customer and project</th><th>Requested by</th><th>Requested</th><th className="right">Bill</th><th className="right">Write-off</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.billId}>
                <td data-label="Project"><button className="cover" aria-label={`Review ${a.projectName}`} onClick={() => go(`/bills/${a.billId}`)}><strong>{a.customerName}</strong></button><small>{a.projectName}</small></td>
                <td data-label="Requested by">{a.requestedBy}</td>
                <td data-label="Requested">{day(a.requestedAt)}{a.status === 'Submitted' && <small className={daysSince(a.requestedAt) > LATE ? 'bad' : undefined}>{daysSince(a.requestedAt) ? `Waiting ${count(daysSince(a.requestedAt), 'day')}` : 'Today'}</small>}</td>
                <td data-label="Bill" className="right">{money(a.billAmount, a.currency)}</td>
                <td data-label="Write-off" className="right"><b>{money(a.writeOffAmount, a.currency)}</b>{a.writeOffAmount > a.writeOffLimit && <small className="bad">Limit {money(a.writeOffLimit, a.currency)}</small>}</td>
                <td data-label="Status"><Status value={a.status} text={a.status === 'Submitted' ? 'Waiting for me' : undefined} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  );
}
