import { ArrowDownUp, ChevronRight, Search } from 'lucide-react';
import { useEffect, useState } from 'react';
import { count, day, daysSince, get, money, type ApiError, type Approval } from './api';
import type { Context } from './Assistant';
import { Loading, Message, Pick } from './ui';

const LATE = 5, PAGE = 10;
export type Kind = 'wait' | 'approved' | 'rejected' | 'none';
export const kindOf = (a: Approval): Kind => (a.status === 'Submitted' ? 'wait' : a.neededApproval === false ? 'none' : a.status === 'Returned' || a.status === 'Rejected' ? 'rejected' : 'approved');
const label: Record<Kind, [string, string]> = { wait: ['warning', 'Awaiting My Approval'], approved: ['success', 'Approved'], rejected: ['error', 'Rejected'], none: ['neutral', 'No Approval Needed'] };
export const KindTag = ({ kind }: { kind: Kind }) => <span className={`tag ${label[kind][0]}`} data-testid="status">{label[kind][1]}</span>;
export const waited = (at: string) => { const n = daysSince(at); return { text: n ? `Waiting ${count(n, 'day')}` : 'Requested today', late: n > LATE }; };

type Tab = 'wait' | 'done' | 'none' | 'all';
type View = { tab: Tab; text: string; customer: string; by: string; wait: string; period: string; status: string; sort: string; size: number };
const first: View = { tab: 'wait', text: '', customer: '', by: '', wait: '', period: '30', status: '', sort: 'wait', size: PAGE };
const order: Record<Kind, number> = { wait: 0, approved: 1, rejected: 1, none: 2 };
const sorts: Record<string, (a: Approval, b: Approval) => number> = {
  wait: (a, b) => order[kindOf(a)] - order[kindOf(b)] || a.requestedAt.localeCompare(b.requestedAt) || b.writeOffAmount - a.writeOffAmount,
  large: (a, b) => b.writeOffAmount - a.writeOffAmount, small: (a, b) => a.writeOffAmount - b.writeOffAmount, new: (a, b) => b.requestedAt.localeCompare(a.requestedAt),
  customer: (a, b) => (a.customerName ?? '').localeCompare(b.customerName ?? '') || a.projectName.localeCompare(b.projectName),
};
const periods = [['7', 'Last 7 days'], ['30', 'Last 30 days'], ['90', 'Last 90 days'], ['year', 'This year'], ['365', 'Last 12 months']] as const;
const inPeriod = (a: Approval, period: string) => { const at = a.decidedAt ?? a.requestedAt; return kindOf(a) === 'wait' || (period === 'year' ? new Date(at).getFullYear() === new Date().getFullYear() : daysSince(at) <= Number(period)); };
const sum = (list: Approval[], of: (a: Approval) => number) => {
  const by = list.reduce<Record<string, number>>((t, a) => ({ ...t, [a.currency]: (t[a.currency] ?? 0) + of(a) }), {});
  return Object.entries(by).map(([c, n]) => money(n, c)).join(' and ') || money(0, null);
};

// The list keeps its filters, and the detail page its order, while the person goes back and forth.
let kept = first;
export let shownIds: number[] = [];

export function Approvals({ go, setContext }: { go: (to: string) => void; setContext: (c: Context) => void }) {
  const [all, setAll] = useState<Approval[]>();
  const [problem, setProblem] = useState<string>();
  const [v, setView] = useState(kept);
  const set = (part: Partial<View>) => setView((old) => (kept = { ...old, size: PAGE, ...part }));
  useEffect(() => { get<Approval[]>('/api/approvals').then(setAll, (e: ApiError) => setProblem(e.message)); }, []);
  useEffect(() => setContext({ title: 'Write-off approvals', ideas: ['What should I look for in a reason for a write-off?', 'Who can approve a write-off?'] }), [setContext]);
  if (!all) return <main>{problem ? <Message kind="error">{problem}</Message> : <Loading>Loading</Loading>}</main>;

  const waiting = all.filter((a) => kindOf(a) === 'wait');
  const tabs: Record<Tab, Approval[]> = { wait: waiting, done: all.filter((a) => a.decidedByMe), none: all.filter((a) => kindOf(a) === 'none'), all };
  const base = tabs[v.tab].filter((a) => v.tab === 'wait' || inPeriod(a, v.period));
  const rows = base.filter((a) => `${a.customerName ?? ''} ${a.projectName} ${a.projectId} ${a.requestedBy}`.toLowerCase().includes(v.text.trim().toLowerCase()))
    .filter((a) => (!v.customer || a.customerName === v.customer) && (!v.by || a.requestedBy === v.by) && (v.tab !== 'wait' || !v.wait || waited(a.requestedAt).late) && (v.tab !== 'all' || !v.status || kindOf(a) === v.status))
    .toSorted(sorts[v.sort]!);
  shownIds = rows.map((a) => a.billId);
  const late = waiting.filter((a) => waited(a.requestedAt).late).toSorted(sorts.wait!);
  const oldest = waiting.toSorted(sorts.wait!)[0];
  const largest = waiting.toSorted(sorts.large!)[0];
  const filtered = !!(v.text || v.customer || v.by || (v.tab === 'wait' && v.wait) || (v.tab === 'all' && v.status));
  const options = (of: (a: Approval) => string | null) => { const n = new Map<string, number>(); for (const a of base) { const k = of(a); if (k) n.set(k, (n.get(k) ?? 0) + 1); } return [{ value: '', label: 'All' }, ...[...n].sort(([a], [b]) => a.localeCompare(b)).map(([k, c]) => ({ value: k, label: k, count: c }))]; };
  const limits = [...new Set(all.map((a) => money(a.writeOffLimit, a.currency)))];
  const meta = (a: Approval) => { const k = kindOf(a); if (k === 'none') return { text: 'Applied without approval', late: false }; if (k === 'wait') return waited(a.requestedAt); return { text: `${label[k][1]}${a.decidedAt ? ` ${day(a.decidedAt)}` : ''}`, late: false }; };
  const more = rows.length - v.size;

  return (
    <main>
      <div><h1>Write-off approvals</h1><p className="lead">{limits.length === 1 ? `Write-offs over ${limits[0]} need your approval.` : 'Write-offs over the limit of their business unit need your approval.'}</p></div>
      <div className="stats card-row">
        <button onClick={() => set({ ...first })}><span className="k">Awaiting My Approval</span><b>{waiting.length}</b><small>{sum(waiting, (a) => a.writeOffAmount)} write-off in total</small></button>
        <button onClick={() => set({ ...first, wait: 'late' })}><span className="k">Waiting Over {LATE} Days</span><b className={late.length ? 'bad' : undefined}>{late.length}</b><small>{oldest ? `Longest: ${count(daysSince(oldest.requestedAt), 'day')} · ${oldest.customerName}` : 'Nothing is waiting'}</small></button>
        <div><span className="k">Billing Blocked</span><b>{sum(waiting, (a) => a.billAmount)}</b><small>Left to bill on {count(waiting.length, 'bill')}</small></div>
        <button disabled={!largest} onClick={() => largest && go(`/bills/${largest.billId}`)}><span className="k">Largest Request</span><b>{largest ? money(largest.writeOffAmount, largest.currency) : '—'}</b><small>{largest ? `${largest.customerName} · ${largest.projectName}` : 'Nothing is waiting'}</small></button>
      </div>
      <div className="tabs" role="tablist" aria-label="Write-offs">
        {([['wait', 'Awaiting My Approval'], ['done', 'Decided by Me'], ['none', 'No Approval Needed'], ['all', 'All Write-Offs']] as const).map(([key, text]) => <button key={key} role="tab" aria-selected={v.tab === key} onClick={() => set({ ...first, tab: key })}>{text} <span>{tabs[key].length}</span></button>)}
      </div>
      <div className="filters tight">
        <span className="search grow"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search write-offs" placeholder="Customer, engagement or person" value={v.text} onChange={(e) => set({ text: e.target.value })} /></span>
        {v.tab !== 'wait' && <Pick inline label="Period" value={v.period} set={(period) => set({ period })} options={periods.map(([value, text]) => ({ value, label: text }))} />}
        <Pick inline label="Customer" value={v.customer} set={(customer) => set({ customer })} options={options((a) => a.customerName)} />
        <Pick inline label="Requested by" value={v.by} set={(by) => set({ by })} options={options((a) => a.requestedBy)} />
        {v.tab === 'wait' && <Pick inline label="Waiting" value={v.wait} set={(wait) => set({ wait })} options={[{ value: '', label: 'Any time' }, { value: 'late', label: `Over ${LATE} days`, count: late.length }]} />}
        {v.tab === 'all' && <Pick inline label="Status" value={v.status} set={(status) => set({ status })} options={[{ value: '', label: 'All' }, ...(Object.keys(label) as Kind[]).map((k) => ({ value: k, label: label[k][1], count: base.filter((a) => kindOf(a) === k).length }))]} />}
        {filtered && <button className="link" onClick={() => set({ text: '', customer: '', by: '', wait: '', status: '' })}>Clear Filters</button>}
        <span className="found muted" role="status">{count(rows.length, 'write-off')}{rows.length > 0 && ` · ${sum(rows, (a) => a.writeOffAmount)}`}</span>
        <Pick inline label="Sort by" value={v.sort} set={(sort) => set({ sort })} options={[{ value: 'wait', label: 'Longest waiting' }, { value: 'large', label: 'Largest write-off' }, { value: 'small', label: 'Smallest write-off' }, { value: 'new', label: 'Newest request' }, { value: 'customer', label: 'Customer A–Z' }]} />
      </div>
      {rows.length === 0 ? <div className="card empty"><b>{filtered ? 'No write-offs match' : v.tab === 'wait' ? 'Nothing is waiting for your approval' : 'No write-offs in this period'}</b>{filtered && <p>Change the search or clear the filters.</p>}</div> : (
        <div className="card">
          <table className="rows">
            <thead><tr><th>Customer · Engagement</th><th>Business Unit</th><th>Requested By</th><th>Requested</th><th className="right"><button className="sort" aria-label={v.sort === 'large' ? 'Write-Off, sort smallest first' : 'Write-Off, sort largest first'} onClick={() => set({ sort: v.sort === 'large' ? 'small' : 'large' })}>Write-Off <ArrowDownUp size={14} aria-hidden="true" /></button></th><th>Status</th><th aria-label="Open" /></tr></thead>
            <tbody>
              {rows.slice(0, v.size).map((a) => { const m = meta(a), k = kindOf(a); return (
                <tr key={a.billId}>
                  <td data-label="Customer"><button className="cover" aria-label={`Open write-off ${money(a.writeOffAmount, a.currency)}, ${a.customerName}, ${a.projectName}, ${label[k][1]}`} onClick={() => go(`/bills/${a.billId}`)}><strong>{a.customerName}</strong></button><small>{a.projectName}</small></td>
                  <td data-label="Business Unit">{a.businessUnit ?? '—'}<code>{a.projectId}</code></td>
                  <td data-label="Requested By">{a.requestedBy}</td>
                  <td data-label="Requested">{day(a.requestedAt)}<small className={m.late ? 'bad' : undefined}>{m.text}</small></td>
                  <td data-label="Write-Off" className="right"><b>{money(a.writeOffAmount, a.currency)}</b></td>
                  <td data-label="Status"><KindTag kind={k} /></td>
                  <td className="next"><ChevronRight size={16} aria-hidden="true" /></td>
                </tr>
              ); })}
            </tbody>
          </table>
          {more > 0 && <div className="more"><span className="muted">Showing {v.size} of {rows.length}</span><button className="second blue" onClick={() => setView((o) => (kept = { ...o, size: o.size + PAGE }))}>Show {Math.min(PAGE, more)} More</button></div>}
        </div>
      )}
    </main>
  );
}
