import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useState } from 'react';
import { count, day, get, money, post, when, type Approval, type ApiError, type BillView } from './api';
import { AiCard } from './Ai';
import { kindOf, KindTag, shownIds, waited } from './Approvals';
import { brand } from './brand';
import { Dialog, Loading, Message, type Note } from './ui';

const MIN = 10, MAX = 500;
type Props = { view: BillView; go: (to: string) => void; reload: () => Promise<void>; say: (n: Note) => void };

/** One write-off for the approver: what, why, and a decision. */
export function WriteOff({ view, go, reload, say }: Props) {
  const { bill: b, lines, history, canDecide } = view;
  const [ids, setIds] = useState(shownIds);
  const [asking, setAsking] = useState<'Approve' | 'Return'>();
  const [comment, setComment] = useState('');
  const [add, setAdd] = useState(false);
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  // Opened by a link, without the list: ask which others are waiting.
  useEffect(() => { if (!shownIds.includes(b.billId)) get<Approval[]>('/api/approvals').then((all) => setIds(all.filter((a) => kindOf(a) === 'wait' || a.billId === b.billId).map((a) => a.billId)), () => undefined); }, [b.billId]);

  const show = (n: number) => money(n, b.currency);
  const off = lines.filter((l) => l.writeOff > 0);
  const [writeOff, open, bill] = [off.reduce((s, l) => s + l.writeOff, 0), lines.reduce((s, l) => s + l.openAmount, 0), lines.reduce((s, l) => s + l.bill, 0)];
  const first = b.preparedBy.split(' ')[0];
  const at = ids.indexOf(b.billId);
  const decision = history.findLast((e) => ['Approve', 'Return', 'Reject'].includes(e.action));
  const kind = b.status === 'Submitted' ? 'wait' : b.status === 'Returned' || b.status === 'Rejected' ? 'rejected' : decision ? 'approved' : 'none';
  const wait = b.requestedAt && kind === 'wait' ? waited(b.requestedAt) : undefined;
  const size = comment.trim().length;
  const wrong = asking === 'Return' ? (!size ? 'Enter a reason for rejecting.' : size < MIN ? `Enter at least ${MIN} characters.` : undefined) : add && !size ? 'Enter a comment or clear the box.' : undefined;
  const start = (d: 'Approve' | 'Return') => { setComment(''); setAdd(false); setTried(false); setAsking(d); };
  const decide = async () => {
    setTried(true);
    if (wrong || !asking) return;
    setBusy(true); setProblem(undefined);
    try {
      await post(`/api/bills/${b.billId}/decision`, { version: b.version, contentHash: b.contentHash, decision: asking, comment: comment.trim() || null });
      say({ text: asking === 'Approve' ? 'Write-off approved. The bill is on its way to SAP.' : `Write-off rejected. Returned to ${first} with your reason.` });
    } catch (e) { setProblem((e as ApiError).message); }
    setAsking(undefined); setBusy(false);
    await reload().catch((e: ApiError) => setProblem(e.message));
  };
  const next = ids.slice(at + 1).concat(ids.slice(0, Math.max(0, at)))[0];

  return (
    <>
      <main>
        {problem && <Message kind="error">{problem}</Message>}
        <section className="card">
          <div className="between title"><div><div className="row"><h1>{b.customerName}</h1><KindTag kind={kind} /></div><p>{b.projectName} <code>{b.projectId}</code></p>
            <p className="muted">Requested by {b.preparedBy}, Engagement Manager{b.requestedAt && ` · ${day(b.requestedAt)}`}{wait && <b className={wait.late ? 'bad' : undefined}> · {wait.text}</b>}</p></div>
            {ids.length > 1 && at >= 0 && <div className="row pager"><span className="muted">{at + 1} of {ids.length}</span><button className="step-button" aria-label="Previous write-off" disabled={at === 0} onClick={() => go(`/bills/${ids[at - 1]}`)}><ChevronLeft size={18} /></button><button className="step-button" aria-label="Next write-off" disabled={at === ids.length - 1} onClick={() => go(`/bills/${ids[at + 1]}`)}><ChevronRight size={18} /></button></div>}</div>
          <dl className="stats">
            <div><dt>Write-Off</dt><dd className="bad" data-testid="total-write-off">{show(writeOff)}</dd><dd className="sub">{count(off.length, 'booking')}</dd></div>
            <div><dt>Over the Limit</dt><dd>{show(Math.max(0, writeOff - view.writeOffLimit))}</dd><dd className="sub">Limit {show(view.writeOffLimit)}{b.businessUnit && ` for ${b.businessUnit}`}</dd></div>
            <div><dt>Share Written Off</dt><dd>{open ? ((writeOff / open) * 100).toFixed(1) : '0.0'}%</dd><dd className="sub">Of {show(open)} open WIP</dd></div>
            <div className="main"><dt>Bill After Write-Off</dt><dd data-testid="total-bill">{show(bill)}</dd><dd className="sub">{b.projectName}</dd></div>
          </dl>
        </section>
        {decision && kind !== 'wait' && <Message kind={kind === 'approved' ? 'success' : 'warning'}>{kind === 'approved' ? 'Approved' : 'Rejected'} by {decision.who} · {when(decision.at)}{b.decisionComment && ` · “${b.decisionComment}”`}</Message>}
        {off.length > 0 && (
          <AiCard title={`${brand.name}'s check`} billId={b.billId} summary={view.summary} aboutWriteOff points={[...new Set(off.map((l) => l.reason))].join(' ')}>
            <div className="reason-from"><h4>{b.requestNote ? 'Note' : 'Reason'} from {first}</h4><p>{b.requestNote ?? [...new Set(off.map((l) => l.reason))].join(' · ')}</p></div>
          </AiCard>
        )}
        <section className="card" aria-labelledby="off">
          <div className="between part"><h2 id="off">Bookings to write off</h2><span className="muted">{count(off.length, 'booking')}</span></div>
          <table className="bookings why">
            <thead><tr><th>Date</th><th>Booking</th><th>Why</th><th className="right">Write-Off</th></tr></thead>
            <tbody>{off.map((l) => <tr key={l.entryId}><td className="date"><b>{day(l.postingDate)}</b></td><td>{l.text}<small>{l.type === 'Time' ? `${l.grade} · ${l.quantity} h × ${show(l.appliedRate ?? 0)}` : l.type}</small></td>
              <td>{l.reason}<code>{view.findings.filter((f) => f.entryId === l.entryId).map((f) => f.rule).join(', ')}</code></td><td className="right"><b>{show(l.writeOff)}</b></td></tr>)}</tbody>
            <tfoot><tr className="sum-row"><td colSpan={3}>Total write-off</td><td className="right bad">{show(writeOff)}</td></tr></tfoot>
          </table>
        </section>
      </main>
      <div className="bar" role="region" aria-label="Decision">
        <button className="second" onClick={() => go('/approvals')}><ArrowLeft size={16} aria-hidden="true" />Approvals</button>
        <div className="sum"><small>Write-off</small><strong className="bad">{show(writeOff)}</strong></div>
        {busy && <Loading>Checking with SAP</Loading>}
        <div className="buttons">
          {canDecide ? <><button className="danger" disabled={busy} onClick={() => start('Return')}>Reject</button><button className="primary" disabled={busy} onClick={() => start('Approve')}>Approve</button></>
            : next !== undefined && next !== b.billId && <button className="primary" onClick={() => go(`/bills/${next}`)}>Next Request<ArrowRight size={16} aria-hidden="true" /></button>}
        </div>
      </div>
      {asking && (
        <Dialog title={asking === 'Approve' ? 'Approve this write-off?' : 'Reject this write-off?'} close={() => setAsking(undefined)}
          sub={asking === 'Approve' ? `${show(writeOff)} is written off. The bill of ${show(bill)} then goes to SAP.` : `${first} has to change it and send it again. The bill cannot go to SAP until then.`}
          foot={<><button className="quiet" onClick={() => setAsking(undefined)}>Cancel</button><button className={asking === 'Approve' ? 'primary' : 'danger full'} disabled={busy} onClick={decide}>{asking === 'Approve' ? 'Approve Write-Off' : 'Reject Write-Off'}</button></>}>
          {asking === 'Approve' && <label className="tick-line"><input type="checkbox" checked={add} onChange={(e) => { setAdd(e.target.checked); setComment(''); }} />Add a comment for {first}</label>}
          {(asking === 'Return' || add) && <label className="field"><span><b>{asking === 'Return' ? 'Reason' : 'Comment'}</b> {asking === 'Return' && <small>Required</small>}</span><textarea aria-label={asking === 'Return' ? 'Reason' : 'Comment'} rows={4} maxLength={MAX} value={comment} aria-invalid={tried && !!wrong} onChange={(e) => setComment(e.target.value)} />
            <span className="between"><small className="bad" role={tried && wrong ? 'alert' : undefined}>{tried && wrong}</small><small>{comment.length} / {MAX}</small></span></label>}
        </Dialog>
      )}
    </>
  );
}
