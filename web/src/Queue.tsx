import { LayoutGrid, List, Search } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError, count, day, get, money, period, post, when, type Project } from './api';
import type { Context } from './Assistant';
import { Loading, Message, Pick } from './ui';

const YEAR = 365.25 * 86_400_000;
const length = (p: Project) => (p.startDate && p.endDate ? new Date(p.endDate).getTime() - new Date(p.startDate).getTime() : undefined);
const months = (p: Project) => { const ms = length(p); if (ms === undefined) return ''; const n = Math.max(1, Math.round(ms / (YEAR / 12))); return n < 24 ? count(n, 'month') : count(Math.round(n / 12), 'year'); };
const spans: [string, string, (p: Project) => boolean][] = [
  ['short', 'Under 1 year', (p) => (length(p) ?? -1) >= 0 && length(p)! < YEAR],
  ['middle', '1 to 3 years', (p) => (length(p) ?? 0) >= YEAR && length(p)! <= 3 * YEAR],
  ['long', 'Over 3 years', (p) => (length(p) ?? 0) > 3 * YEAR],
  ['none', 'Dates not available', (p) => length(p) === undefined],
];
const blocked = (p: Project) => p.findings.some((f) => f.severity === 'Block');

// What the bill of a project is doing, in the two columns of the queue.
const documents: Record<string, [string, string]> = { Draft: ['brand', 'In preparation'], Approved: ['off', 'Requested'], Refused: ['error', 'Refused by SAP'], Posted: ['success', 'Posted'] };
const writeOffs: Record<string, [string, string]> = { Submitted: ['warning', 'Pending approval'], Returned: ['error', 'Rejected'], Rejected: ['error', 'Rejected'] };
const Dot = ({ of }: { of: [string, string] | undefined }) => (of ? <span className={`dot ${of[0]}`}><b>1</b> {of[1]}</span> : <span className="none" aria-label="None">—</span>);
const document_ = (p: Project) => (p.billStatus ? documents[p.billStatus] : undefined);
const writeOff = (p: Project): [string, string] | undefined => (p.billStatus ? writeOffs[p.billStatus] ?? ((p.writeOffAmount ?? 0) > 0 && ['Approved', 'Posted'].includes(p.billStatus) ? ['success', 'Approved'] : undefined) : undefined);

type Props = { go: (to: string) => void; setContext: (c: Context) => void; loaded?: (projects: Project[]) => void; find?: string };

export function Queue({ go, setContext, loaded, find }: Props) {
  const [projects, setProjects] = useState<Project[]>();
  const [problem, setProblem] = useState<string>();
  const [opening, setOpening] = useState<string>();
  const [text, setText] = useState('');
  const [centre, setCentre] = useState('');
  const [show, setShow] = useState('');
  const [span, setSpan] = useState('');
  const [cards, setCards] = useState(false);
  const alive = useRef(true);
  // "Show in Queue" from a notification looks for one project.
  useEffect(() => { if (find) { setText(find); setCentre(''); setShow(''); setSpan(''); } }, [find]);
  const fail = (e: ApiError) => { setOpening(undefined); setProblem(e.message); };

  const load = useCallback(() => get<Project[]>('/api/projects').then((p) => { setProjects(p); loaded?.(p); }, fail), [loaded]);
  useEffect(() => { alive.current = true; void load(); return () => { alive.current = false; }; }, [load]);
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

  const run = useRef(open);
  run.current = open;
  useEffect(() => setContext({
    title: 'Billing queue',
    ideas: ['Which project should I bill first?', 'What is blocking my bills?', 'How much is open?', 'When do I postpone and when do I write off?'],
    decisions: projects?.flatMap((p) => { const f = p.findings.find((x) => x.severity === 'Block') ?? p.findings.find((x) => x.severity === 'Confirm'); return f && p.billStatus !== 'Submitted' ? [{ key: `${p.projectId}:${f.key}`, title: p.projectName ?? p.projectId, sub: `${p.customerName} · ${money(p.openAmount, p.currency)}`, text: f.message, block: f.severity === 'Block', open: () => void run.current(p) }] : []; }).sort((a, b) => Number(b.block) - Number(a.block)),
  }), [setContext, projects]);

  const all = projects ?? [];
  const centres = [...new Set(all.map((p) => p.profitCentre).filter((c): c is string => !!c))].sort();
  const rows = all.filter((p) => `${p.projectName ?? ''} ${p.projectId} ${p.customerName ?? ''} ${p.customerId ?? ''}`.toLowerCase().includes(text.trim().toLowerCase()))
    .filter((p) => !centre || p.profitCentre === centre)
    .filter((p) => !show || (show === 'block' ? blocked(p) : show === 'any' ? p.findings.length > 0 : p.findings.length === 0))
    .filter((p) => !span || spans.find(([v]) => v === span)![2](p));
  const totals = Object.entries(all.reduce<Record<string, number>>((t, p) => (p.currency ? { ...t, [p.currency]: (t[p.currency] ?? 0) + p.openAmount } : t), {}));
  const fresh = all.map((p) => p.dataAsOf).filter((d): d is string => !!d).sort()[0];
  const name = (p: Project) => p.projectName ?? p.projectId;
  const cover = (p: Project) => <button className="cover" disabled={!!opening} aria-label={`Open bill for ${name(p)}`} onClick={() => open(p)}><strong>{name(p)}</strong></button>;
  const dates = (p: Project) => (p.startDate && p.endDate ? <>{day(p.startDate)} – {day(p.endDate)}<small>{months(p)}</small></> : <span className="none">—</span>);

  return (
    <main>
      <div>
        <p className="step">Step 1 · Access and select context</p>
        <h1>Billing queue</h1>
        {projects && <p className="lead"><b>{all.length}</b> {all.length === 1 ? 'engagement' : 'engagements'} · <b>{totals.map(([c, n]) => money(n, c)).join(' and ') || money(0, null)}</b> available WIP for the {period().name} billing period. Select one to set its billing context.</p>}
      </div>
      {problem && <Message kind="error">{problem}</Message>}
      {!projects ? !problem && <Loading>Checking your projects</Loading> : all.length === 0 ? <div className="card empty">You have no projects in SAP at the moment.</div> : (
        <>
          <div className="filters">
            <label className="grow">Search<span className="search"><Search size={16} aria-hidden="true" /><input type="search" placeholder="Search by project, project ID or customer" value={text} onChange={(e) => setText(e.target.value)} /></span></label>
            <Pick label="Profit Center" value={centre} set={setCentre} options={[{ value: '', label: 'All profit centres' }, ...centres.map((c) => ({ value: c, label: c, count: all.filter((p) => p.profitCentre === c).length }))]} />
            <Pick label="Findings" value={show} set={setShow} options={[{ value: '', label: 'All' }, { value: 'block', label: 'Has blocking findings', count: all.filter(blocked).length }, { value: 'any', label: 'Has any findings', count: all.filter((p) => p.findings.length > 0).length }, { value: 'none', label: 'No findings', count: all.filter((p) => p.findings.length === 0).length }]} />
            <Pick label="Duration · Start Date – End Date" value={span} set={setSpan} options={[{ value: '', label: 'All durations' }, ...spans.map(([value, label, is]) => ({ value, label, count: all.filter(is).length }))]} />
            <span className="found muted" role="status">{opening ? <Loading>Syncing project</Loading> : count(rows.length, 'engagement')}</span>
            <div className="switch" role="radiogroup" aria-label="View">
              <button role="radio" aria-label="List" title="List view" aria-checked={!cards} onClick={() => setCards(false)}><List size={18} /></button>
              <button role="radio" aria-label="Tiles" title="Tiles view" aria-checked={cards} onClick={() => setCards(true)}><LayoutGrid size={18} /></button>
            </div>
          </div>
          {rows.length === 0 ? <div className="card empty">No engagements match. Change the search or the filters.</div> : cards ? (
            <ul className="tiles">
              {rows.map((p) => (
                <li key={p.projectId} className="card tile">
                  <div className="between top-line"><div>{cover(p)}<code>{p.projectId}</code></div><code>{p.profitCentre}</code></div>
                  <div>{p.customerName ?? 'New project'}<code>{[p.customerId, p.managers ?? 'Empty'].filter(Boolean).join(' · ')}</code></div>
                  <div className="between tile-part"><span><small>Net Value</small><b className="amount">{money(p.openAmount, p.currency)}</b></span><span className="right">{dates(p)}</span></div>
                  <div className="tile-two"><span><small>PBDs</small><Dot of={document_(p)} /></span><span><small>Write-Offs</small><Dot of={writeOff(p)} /></span></div>
                </li>
              ))}
            </ul>
          ) : (
            <table className="card rows">
              <thead><tr><th>Project</th><th>Customer Name</th><th>Start Date · End Date</th><th>Billing Due Date</th><th>To Bill</th><th>Project Manager</th><th>PBDs</th><th>Write-Offs</th></tr></thead>
              <tbody>
                {rows.map((p) => (
                  <tr key={p.projectId}>
                    <td data-label="Project">{cover(p)}<code>{p.projectId}</code></td>
                    {p.dataAsOf ? (
                      <>
                        <td data-label="Customer Name">{p.customerName}<code>{p.customerId}</code></td>
                        <td data-label="Start Date · End Date">{dates(p)}</td>
                        <td data-label="Billing Due Date">{p.billingDue ? <>{day(p.billingDue)}<small>Next schedule date</small></> : <span className="none">—</span>}</td>
                        <td data-label="To Bill"><b>{money(p.openAmount, p.currency)}</b></td>
                        <td data-label="Project Manager">{p.managers ?? <span className="none">Empty</span>}</td>
                      </>
                    ) : <td colSpan={5} className="muted">New project. Its data is loaded when you open it.</td>}
                    <td data-label="PBDs"><Dot of={document_(p)} /></td>
                    <td data-label="Write-Offs"><Dot of={writeOff(p)} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {fresh && <p className="muted">Data as of {when(fresh)} or later.</p>}
        </>
      )}
    </main>
  );
}
