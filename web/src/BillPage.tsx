import { AlertCircle, ArrowLeft, ArrowRight, Check, Clock, History, Info, List, Plus, Sparkle } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ApiError, call, count, get, money, period, post, when, type BillView, type Pending } from './api';
import type { Context } from './Assistant';
import { brand } from './brand';
import { Summary } from './BillParts';
import { Checks, SapDocument, stepsOf } from './Checks';
import { h, hours, part, type Change } from './Treat';
import { Dialog, Drawer, Loading, Menu, Message, Status, Toast, type Note } from './ui';
import { lineFindings, WipSummary, WipTable } from './Wip';
import { WriteOff } from './WriteOff';

type Props = { id: number; go: (to: string) => void; setContext: (c: Context) => void; approver: boolean };
const NOTE = 500;

export function BillPage({ id, go, setContext, approver }: Props) {
  const [view, setView] = useState<BillView>();
  const [step, setStep] = useState<'wip' | 'context'>('wip');
  const [tab, setTab] = useState<'summary' | 'table'>('summary');
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [text, setText] = useState('');
  const [byAi, setByAi] = useState(false);
  const [asking, setAsking] = useState<'request' | 'send'>();
  const [message, setMessage] = useState('');
  const [log, setLog] = useState(false);
  const [info, setInfo] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<Note>();
  const [busy, setBusy] = useState(false);
  const [sentBack, setSentBack] = useState<{ who: string; at: string; comment: string }>();
  const hush = useCallback(() => setNote(undefined), []);

  // With `keep`, a text that is typed but not saved stays.
  const load = useCallback(async (keep = false) => {
    const v = await get<BillView>(`/api/bills/${id}`);
    setView(v);
    if (!keep) { setText(v.text?.text ?? ''); setByAi(v.text?.draftedByAi ?? false); }
    setConfirmed((old) => old.filter((k) => v.findings.some((f) => f.key === k)));
    const back = v.bill.status === 'Returned' ? v.history.findLast((e) => e.action === 'Return') : undefined;
    if (back) setSentBack({ who: back.who, at: back.at, comment: v.bill.decisionComment ?? '' });
    setContext({
      title: v.bill.projectName, billId: id,
      ideas: approver ? ['Are the write-off reasons good enough?', 'Which findings should I look at?', 'What happens after I reject?'] : ['What blocks this bill?', 'Why does this bill need a confirmation?', 'How do I add a missing purchase order?', 'Should I postpone or write off?'],
    });
    return v;
  }, [id, setContext, approver]);
  useEffect(() => { load().catch((e: ApiError) => setProblem(e.message)); }, [load]);

  // Posting happens in the background, so look again while it is under way.
  const status = view?.bill.status;
  useEffect(() => {
    if (status !== 'Approved') return;
    const timer = setInterval(() => void load(true).catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [status, load]);

  // An accrual is posted in the background too. When SAP has it, its entry is read into the bill.
  const accruing = view?.pending.some((p) => p.accrualStatus === 'Waiting' || p.accrualStatus === 'Working');
  const accrued = view?.pending.some((p) => p.accrualStatus === 'Posted');
  useEffect(() => {
    if (!view || !(accruing || accrued)) return;
    const timer = setTimeout(async () => {
      try {
        if (accrued) await post(`/api/bills/${id}/refresh`);
        await load(true);
      } catch { setView({ ...view }); } // look again a little later
    }, 2000);
    return () => clearTimeout(timer);
  }, [view, accruing, accrued, id, load]);

  const slot = document.getElementById('crumbs');
  const crumbs = (children: ReactNode) => slot && createPortal(children, slot);
  const home = approver ? ['/approvals', 'Write-Off Approvals'] as const : ['/', 'Billing Queue'] as const;
  const crumb = <><button className="icon" aria-label={`Back to ${home[1]}`} onClick={() => go(home[0])}><ArrowLeft size={18} /></button><button className="link" onClick={() => go(home[0])}>{home[1]}</button><span aria-hidden="true">/</span></>;
  if (!view) return <main>{crumbs(crumb)}{problem ? <Message kind="error">{problem}</Message> : <Loading>Loading the bill</Loading>}</main>;

  const { bill, lines, findings, history, canEdit } = view;
  const auditLog = log && <AuditLog history={history} close={() => setLog(false)} />;
  const auditButton = <button className="pill" onClick={() => setLog(true)}><History size={16} aria-hidden="true" />Audit Log <b>{history.length}</b></button>;
  const toast = note && <Toast note={note} close={hush} />;
  if (approver) return <>{crumbs(<>{crumb}<strong>{bill.customerName} · {bill.projectName}</strong>{auditButton}</>)}<WriteOff view={view} go={go} say={setNote} reload={async () => { await load(); }} />{toast}{auditLog}</>;

  const show = (n: number) => money(n, bill.currency);
  const total = (key: 'bill' | 'postpone' | 'writeOff' | 'openAmount') => Math.round(lines.reduce((sum, l) => sum + l[key], 0) * 100) / 100;
  const [open, writeOff, postpone, toBill] = [total('openAmount'), total('writeOff'), total('postpone'), total('bill')];
  const isOpen = canEdit && status !== 'Submitted';
  const waiting = status === 'Submitted';
  const over = writeOff - view.writeOffLimit;
  // The server decides. This only tells the person beforehand what will happen.
  const needsApproval = view.approval.everyBill || over > 0 || (view.approval.writeOffPercent > 0 && writeOff * 100 > view.approval.writeOffPercent * open);
  const unresolved = stepsOf(view, confirmed).filter((s) => s.state === 'blocked' || s.state === 'confirm').length;
  const time = lines.reduce((s, l) => s + hours(l), 0), timeOf = (k: 'bill' | 'writeOff') => lines.reduce((s, l) => s + part(l, l[k]), 0);

  const run = async (work: () => Promise<Note | undefined>, keep = false) => {
    setBusy(true); setProblem(undefined);
    try { const n = await work(); await load(keep); setNote(n); return true; } catch (e) {
      setProblem((e as ApiError).message);
      scrollTo({ top: 0 });
      if ([409, 422].includes((e as ApiError).status)) await load(keep).catch(() => undefined);
      return false;
    } finally { setBusy(false); }
  };
  const put = async (changes: Change[], words = view.text?.text ?? '', ai = view.text?.draftedByAi ?? false) => (await call<{ version: number }>('PUT', `/api/bills/${id}`, {
    expectedVersion: bill.version, text: words.trim() || null, draftedByAi: ai && !!words.trim(),
    lines: lines.map((l) => { const c = changes.find((x) => x.entryId === l.entryId) ?? l; return { entryId: l.entryId, bill: c.bill, postpone: c.postpone, writeOff: c.writeOff, reason: c.reason?.trim() || null }; }),
  })).version;
  // Every decision is saved at once, so nothing is lost and the rules look at it again.
  const save = (changes: Change[], done: string) => run(async () => { await put(changes); return { text: done }; }, true);
  const saveText = () => run(async () => { await put([], text, byAi); return { text: text.trim() ? 'Narrative saved.' : 'Narrative removed.' }; });
  const move = (to: 'wip' | 'context') => { setStep(to); scrollTo({ top: 0 }); };
  const toContext = async () => { if (view.needsSave && !(await run(async () => { await put([]); return undefined; }, true))) return; move('context'); };
  const request = async () => {
    if (unresolved === 0) { setAsking(needsApproval ? 'request' : 'send'); return; }
    await toContext();
    setNote({ text: `Resolve ${count(unresolved, 'check')} first. Then the request can be sent.`, kind: 'info' });
  };
  const submit = () => { setAsking(undefined); return run(async () => {
    const version = view.needsSave || text.trim() !== (view.text?.text ?? '') ? await put([], text, byAi) : bill.version;
    await load();
    const r = await post<{ needsApproval: boolean }>(`/api/bills/${id}/submit`, { version, confirmed, note: needsApproval ? message.trim() || null : null });
    setMessage(''); setSentBack(undefined); setStep('wip'); scrollTo({ top: 0 });
    return { text: r.needsApproval ? 'Write-off sent to Finance for approval.' : 'Sent. The bill is on its way to SAP.' };
  }); };
  const withdraw = () => run(async () => { await put([]); return { text: 'Request withdrawn. You can change the bookings again.' }; });
  const draft = async () => {
    let d: { text: string; byAi: boolean } | undefined;
    // The draft is about the saved bill, so save first.
    if (await run(async () => {
      if (view.needsSave) await put([]);
      d = await post<{ text: string; byAi: boolean }>('/assistant/draft', { billId: id });
      return { text: d.byAi ? 'A draft is ready. Read it, change it if needed, then save.' : 'This is a plain text from the data, without the assistant. Read it, then save.', kind: 'info' };
    }, true) && d) { setText(d.text); setByAi(d.byAi); }
  };
  const accrue = (p: Pending) => run(async () => { await post(`/api/bills/${id}/accruals`, { itemId: p.itemId }); return { text: 'Sent to SAP. The booking appears here when SAP has it.' }; }, true);
  const confirm = (keys: string[], on: boolean) => setConfirmed((c) => (on ? [...new Set([...c, ...keys])] : c.filter((k) => !keys.includes(k))));
  const checkAgain = () => run(async () => { await post(`/api/bills/${id}/refresh`); return { text: 'Checked with SAP again.' }; }, true);
  const reasons = [...Map.groupBy(lines.filter((l) => l.writeOff > 0), (l) => l.reason ?? 'No reason')];
  const sent = status === 'Approved' || status === 'Posted';
  const lineWork = lineFindings(view).length;

  return (
    <>
      {crumbs(<>{crumb}<strong>{bill.customerName} · {bill.projectName}</strong><button className="icon" aria-label="About this project" onClick={() => setInfo(true)}><Info size={16} /></button><span className="period">Billing period <b>{period().range}</b></span>{(step === 'context' || sent) && auditButton}</>)}
      <main>
        {problem && <Message kind="error">{problem}</Message>}
        {bill.postingStatus === 'Person' && <Message kind="error">SAP did not give a clear answer. Someone in the billing team needs to check this bill. It is not sent again by itself.</Message>}
        {(step === 'wip' || !isOpen) && (
          <section className="card">
            <div className="between title"><div><div className="row"><h1>{bill.projectName}</h1><code>{bill.projectId}</code><Status value={bill.status} text={status === 'Draft' ? 'Not sent' : undefined} /></div>
              <p className="muted">{bill.customerName}{bill.businessUnit && ` · ${bill.businessUnit}`} · Data as of {when(bill.dataAsOf)}</p></div>
              <div className="row">
                <Menu label="More" title="More: adjust the bill, related documents and audit log" items={[...(isOpen ? view.pending.filter((p) => !p.accrualStatus || p.accrualStatus === 'Refused').map((p) => ({ label: 'Add Accrual', sub: `${p.text} · ${show(p.amount)}`, icon: <Plus size={16} />, run: () => void accrue(p) })) : []), { label: 'Audit Log', sub: count(history.length, 'record'), icon: <History size={16} />, run: () => setLog(true) }]} />
                {isOpen && <div className="tabs views" role="group" aria-label="View"><button aria-pressed={tab === 'summary'} onClick={() => setTab('summary')}><Sparkle size={13} fill="currentColor" aria-hidden="true" />Summary <span>{lineWork}</span></button><button aria-pressed={tab === 'table'} onClick={() => setTab('table')}><List size={16} aria-hidden="true" />Table</button></div>}
              </div></div>
            <dl className="stats">
              <div><dt>{view.money.isFixedPrice ? 'Contract Value' : 'Billed to Date'}</dt><dd>{view.money.isFixedPrice && view.money.contractValue !== null ? show(view.money.contractValue) : view.money.billedToDate === null ? '—' : show(view.money.billedToDate)}</dd><dd className="sub">{view.money.isFixedPrice ? `${show(view.money.billedToDate ?? 0)} billed` : 'Before this bill'}</dd></div>
              <div><dt>Effort</dt><dd>{h(time)}</dd><dd className="sub">{count(lines.length, 'booking')}</dd></div>
              <div><dt>To Bill</dt><dd>{show(open)}</dd><dd className="sub">Open WIP</dd></div>
              <div className="main"><dt>Bill Now</dt><dd data-testid="total-bill">{show(toBill)}</dd><dd className="sub">{h(timeOf('bill'))}{timeOf('writeOff') > 0 && ` · ${h(timeOf('writeOff'))} written off`}</dd></div>
            </dl>
          </section>
        )}
        {waiting && <section className="card banner"><h2><Clock size={15} aria-hidden="true" />Write-Off Pending Approval</h2><div className="between"><div><h3>Waiting for Finance to approve the write-off</h3><p>{bill.requestedAt && `Sent on ${when(bill.requestedAt)}. `}The bookings are locked until Finance decides.</p>{bill.requestNote && <p className="muted">Your note: “{bill.requestNote}”</p>}</div>{canEdit && <button className="second" disabled={busy} onClick={withdraw}>Withdraw Request</button>}</div></section>}
        {sentBack && isOpen && <section className="card banner red"><h2><AlertCircle size={15} aria-hidden="true" />Write-Off Rejected</h2><div><h3>{sentBack.who} rejected the write-off</h3><p>{when(sentBack.at)} · “{sentBack.comment}”</p><p>Change the bookings and send the request again.</p></div></section>}
        {status === 'Refused' && <Message kind="error">SAP refused the bill: {bill.postingMessage} Change it and send it again.</Message>}
        {status === 'Rejected' && <Message kind="warning">This bill was closed: {bill.decisionComment}</Message>}
        {sent && <SapDocument view={view} />}
        {isOpen && step === 'context' ? <Checks view={view} confirmed={confirmed} confirm={confirm} locked={!isOpen} busy={busy} checkAgain={checkAgain} toWip={() => { setTab('table'); move('wip'); }} text={text} setText={setText} saveText={saveText} draft={draft} byAi={byAi} accrue={accrue} />
          : sent ? null
          : isOpen && tab === 'summary' ? <WipSummary view={view} locked={!isOpen} busy={busy} save={save} confirmed={confirmed} confirm={confirm} />
          : <WipTable view={view} locked={!isOpen} busy={busy} save={save} confirmed={confirmed} confirm={confirm} />}
      </main>

      {(isOpen || waiting) && (
        <div className="bar" role="region" aria-label="Totals">
          {step === 'context' ? <button className="second blue" onClick={() => move('wip')}><ArrowLeft size={16} aria-hidden="true" />WIP Review</button> : <button className="second blue" onClick={() => go('/')}><ArrowLeft size={16} aria-hidden="true" />Billing Queue</button>}
          <dl className="equation"><div><dt>WIP + billing plan</dt><dd>{show(open)}</dd></div><div className="minus"><dt>Write-off</dt><dd className="writeOff" data-testid="total-write-off">{show(writeOff)}</dd></div><div className="minus"><dt>Postpone</dt><dd className="postpone">{show(postpone)}</dd></div><div className="result"><dt>Bill</dt><dd>{show(toBill)}</dd></div></dl>
          {Math.abs(open - writeOff - postpone - toBill) < 0.005 ? <span className="good"><Check size={15} aria-hidden="true" /> Totals reconcile</span> : <span className="bad">Totals do not reconcile</span>}
          <div className="buttons">
            {busy ? <Loading>Saving and checking</Loading> : waiting ? <span className="amber row"><Clock size={16} aria-hidden="true" />Waiting for Finance</span> : null}
            {isOpen && (step === 'wip' && !needsApproval
              ? <button className="primary" disabled={busy || !lines.length} onClick={toContext}>Continue to Bill Context<ArrowRight size={18} aria-hidden="true" /></button>
              : <button className="primary" disabled={busy || !lines.length || (step === 'context' && unresolved > 0)} onClick={request}>{needsApproval ? 'Request Write-Off Approval' : 'Submit to SAP'}<ArrowRight size={18} aria-hidden="true" /></button>)}
          </div>
        </div>
      )}

      {asking === 'request' && (
        <Dialog title="Request write-off approval" sub={over > 0 ? `Write-offs over ${show(view.writeOffLimit)}${bill.businessUnit ? ` in ${bill.businessUnit}` : ''} need approval from Finance. The bill goes to SAP once it is approved.` : 'This bill needs approval from Finance. It goes to SAP once it is approved.'} close={() => setAsking(undefined)}
          foot={<><button className="quiet" onClick={() => setAsking(undefined)}>Cancel</button><button className="primary" disabled={busy} onClick={submit}>Send Request</button></>}>
          <dl className="pair-boxes"><div><dt>Write-Off</dt><dd className="bad">{show(writeOff)}</dd><dd className="sub">{count(lines.filter((l) => l.writeOff > 0).length, 'booking')}</dd></div><div><dt>Over the Limit</dt><dd className="amber">{show(Math.max(0, over))}</dd><dd className="sub">Limit {show(view.writeOffLimit)}</dd></div><div className="main"><dt>Bill After Write-Off</dt><dd>{show(toBill)}</dd><dd className="sub">{bill.projectName}</dd></div></dl>
          <div><b>Reasons</b> <small>From your write-offs</small><ul className="reasons">{reasons.map(([r, list]) => <li key={r}><span>{r}<small>{count(list.length, 'booking')}</small></span><b className="bad">{show(list.reduce((s, l) => s + l.writeOff, 0))}</b></li>)}</ul></div>
          <label className="field"><span><b>Note for Finance</b> <small>Optional</small></span><textarea aria-label="Note for Finance" rows={3} maxLength={NOTE} placeholder="Add context Finance needs, for example a client agreement" value={message} onChange={(e) => setMessage(e.target.value)} /><span className="between"><small>Finance also sees the bookings and their reasons.</small><small>{message.length} / {NOTE}</small></span></label>
        </Dialog>
      )}
      {asking === 'send' && (
        <Dialog title="Submit to SAP" sub="The write-off is inside the limit, so no approval is needed. SAP posts the bill." close={() => setAsking(undefined)} foot={<><button className="quiet" onClick={() => setAsking(undefined)}>Cancel</button><button className="primary" disabled={busy} onClick={submit}>Send to SAP</button></>}>
          <Summary data={view.money} currency={bill.currency} customer={bill.customerName} totals={{ bill: toBill, postpone, writeOff, open }} text={text} />
        </Dialog>
      )}
      {info && (
        <Dialog title={bill.projectName} sub={bill.projectId} close={() => setInfo(false)}>
          <dl className="pairs">{([['Customer', `${bill.customerName}${bill.customerId ? ` · ${bill.customerId}` : ''}`], ['Business unit', bill.businessUnit], ['PO / reference', bill.purchaseOrder ?? 'Missing in SAP'], ['Billing email', bill.billingEmail], ['Project currency', bill.currency], ['Billing currency', bill.billingCurrency], ['Prepared by', bill.preparedBy], ['Open findings', String(findings.length)], ['Data as of', when(bill.dataAsOf)]] as [string, string | null | undefined][]).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v ?? '—'}</dd></div>)}</dl>
        </Dialog>
      )}
      {toast}{auditLog}
    </>
  );
}

function AuditLog({ history, close }: { history: BillView['history']; close: () => void }) {
  const [who, setWho] = useState<'all' | 'system' | 'people'>('all');
  const of = { all: history, system: history.filter((e) => e.who === 'System'), people: history.filter((e) => e.who !== 'System') };
  return (
    <Drawer title="Audit log" close={close}>
      <p className="muted">Every change on this bill, newest first. Entries cannot be edited or deleted.</p>
      <div className="chips" role="group" aria-label="Show">{([['all', 'All'], ['system', `${brand.name} and SAP`], ['people', 'People']] as const).map(([k, label]) => <button key={k} aria-pressed={who === k} onClick={() => setWho(k)}>{label} <span>{of[k].length}</span></button>)}</div>
      <ul className="log">{of[who].toReversed().map((e, i) => <li key={i}><b>{actionText[e.action] ?? e.action}</b><small>{e.who === 'System' ? `${brand.name} and SAP` : e.who}, {when(e.at)}{e.detail && `. ${e.detail}`}</small></li>)}</ul>
    </Drawer>
  );
}

const actionText: Record<string, string> = {
  Approve: 'Write-off approved', Return: 'Write-off rejected, returned for change', Reject: 'Bill closed', ApprovalDenied: 'Approval refused', PostingPosted: 'Posted to SAP', PostingRefused: 'Refused by SAP',
  PostingLater: 'SAP not reached, will try again', PostingUnknown: 'No clear answer from SAP, will look it up', PostingPerson: 'A person needs to check with SAP',
};
