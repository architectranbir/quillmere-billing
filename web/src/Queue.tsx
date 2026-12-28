import { LayoutGrid, List, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, count, day, get, money, post, when, type Project } from './api';
import type { Context } from './Assistant';
import { Findings, Loading, Message, Status } from './ui';

export function Queue({ go, setContext }: { go: (to: string) => void; setContext: (c: Context) => void }) {
  const [projects, setProjects] = useState<Project[]>();
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [text, setText] = useState('');
  const [show, setShow] = useState('all');
  const [cards, setCards] = useState(false);
  const alive = useRef(true);
  const fail = (e: ApiError) => { setOpening(undefined); setProblem(e.message); };

  const load = useCallback(() => get<Project[]>('/api/projects').then(setProjects, fail), []);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
  useEffect(() => setContext({
    title: 'Billing queue',
    ideas: ['Which project should I bill first?', 'What is blocking my bills?', 'How much is open?', 'When do I postpone and when do I write off?'],
  }), [setContext]);

  const open = async (p: Project) => {
    // A finished bill with nothing open is shown as it is. Otherwise the current bill is opened, or a new one.
    if (p.billId && p.openAmount === 0) return go(`/bills/${p.billId}`);
    setOpening(p.projectId);
    setProblem(undefined);
    const address = `/api/projects/${encodeURIComponent(p.projectId)}`;
    try {
      // A project that is not here yet is loaded in the background. Ask again until it is ready.
      for (let i = 0; i < 40 && alive.current; i++) {
        const { state } = await post<{ state: string }>(`${address}/open`);
        if (state === 'Ready') {
          const { billId } = await post<{ billId: number }>(`${address}/bill`);
          if (alive.current) go(`/bills/${billId}`);
          return;
        }
        await new Promise((r) => setTimeout(r, 1500));
      }
      if (alive.current) fail(new ApiError(0, 'The project is taking longer than usual to load. Please try again in a few minutes.'));
    } catch (e) { fail(e as ApiError); }
  };

  const has = (p: Project, s: string) => p.findings.some((f) => f.severity === s);
  const rows = (projects ?? []).filter((p) => `${p.projectName} ${p.projectId} ${p.customerName}`.toLowerCase().includes(text.trim().toLowerCase()))
    .filter((p) => show === 'all' || (show === 'fix' ? has(p, 'Block') : show === 'confirm' ? has(p, 'Confirm') && !has(p, 'Block') : p.findings.every((f) => f.severity === 'Advice') && p.openAmount > 0));
  const totals = Object.entries((projects ?? []).reduce<Record<string, number>>((all, p) => (p.currency ? { ...all, [p.currency]: (all[p.currency] ?? 0) + p.openAmount } : all), {}));
  const fresh = (projects ?? []).map((p) => p.dataAsOf).filter((d): d is string => !!d).sort()[0];
  const name = (p: Project) => p.projectName ?? p.projectId;
  const openButton = (p: Project) => <button className="cover" disabled={!!opening} aria-label={`Open bill for ${name(p)}`} onClick={() => open(p)}><strong>{name(p)}</strong></button>;
  const state = (p: Project) => (opening === p.projectId ? <Loading>Syncing project</Loading> : p.billStatus ? <Status value={p.billStatus} /> : <span className="none">Not started</span>);

  return (
    <main>
      <div>
        <h1>Billing queue</h1>
        {projects && <p className="lead"><b>{projects.length}</b> {projects.length === 1 ? 'project' : 'projects'}, <b>{totals.map(([c, n]) => money(n, c)).join(' and ') || money(0, null)}</b> open. Select one to prepare its bill.</p>}
      </div>
      {problem && <Message kind="error">{problem}</Message>}
      {!projects ? !problem && <Loading>Checking your projects</Loading> : projects.length === 0 ? <div className="card empty">You have no projects in SAP at the moment.</div> : (
        <>
          <div className="filters">
            <label className="grow">Search<span className="search"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Project, project ID or customer" value={text} onChange={(e) => setText(e.target.value)} /></span></label>
            <label>Findings<select value={show} onChange={(e) => setShow(e.target.value)}><option value="all">All</option><option value="fix">Something to fix</option><option value="confirm">Something to confirm</option><option value="ready">Ready to submit</option></select></label>
            <div className="switch" role="group" aria-label="View">
              <button aria-label="List" aria-pressed={!cards} onClick={() => setCards(false)}><List size={18} /></button>
              <button aria-label="Cards" aria-pressed={cards} onClick={() => setCards(true)}><LayoutGrid size={18} /></button>
            </div>
          </div>
          {rows.length === 0 ? <div className="card empty">No project matches your search.</div> : cards ? (
            <ul className="tiles">
              {rows.map((p) => (
                <li key={p.projectId} className="card tile">
                  <div>{openButton(p)}<code>{p.projectId}</code></div>
                  <span className="muted">{p.customerName ?? 'Its data is loaded when you open it.'}</span>
                  {p.dataAsOf && <span className="amount">{money(p.openAmount, p.currency)}</span>}
                  <Findings items={p.findings} />
                  <div>{state(p)}</div>
                </li>
              ))}
            </ul>
          ) : (
            <table className="card rows">
              <thead><tr><th>Project</th><th>Customer</th><th>Start and end</th><th>Billing due</th><th className="right">To bill</th><th>Findings</th><th>Bill</th></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.projectId}>
                    <td data-label="Project">{openButton(p)}<code>{p.projectId}</code></td>
                    {p.dataAsOf ? (
                      <>
                        <td data-label="Customer">{p.customerName}<small>{p.customerId}</small></td>
                        <td data-label="Start and end">{p.startDate && p.endDate ? `${day(p.startDate)} – ${day(p.endDate)}` : <span className="none">Not set</span>}<small>{p.businessUnit}</small></td>
                        <td data-label="Billing due">{p.billingDue ? day(p.billingDue) : <span className="none">Not set</span>}</td>
                        <td data-label="To bill" className="right"><b>{money(p.openAmount, p.currency)}</b></td>
                        <td data-label="Findings"><Findings items={p.findings} /></td>
                      </>
                    ) : <td colSpan={5} className="muted">New project. Its data is loaded when you open it.</td>}
                    <td data-label="Bill">{state(p)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {fresh && <p className="muted">Data as of {when(fresh)} or later. {count(rows.length, 'project')} shown.</p>}
        </>
      )}
    </main>
  );
}
