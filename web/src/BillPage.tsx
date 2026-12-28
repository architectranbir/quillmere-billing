import { ArrowLeft, History, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, call, count, day, daysSince, get, money, post, when, type BillView, type Line, type Pending } from './api';
import type { Context } from './Assistant';
import { Amounts, BillText, NotBooked, Split, Summary } from './BillParts';
import { Dialog, Loading, Message, Status } from './ui';

type Choice = { bill: string; postpone: string; writeOff: string; reason: string };
const toChoice = (l: Line): Choice => ({ bill: String(l.bill), postpone: String(l.postpone), writeOff: String(l.writeOff), reason: l.reason ?? '' });
const cents = (text: string) => (/^\d+(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : NaN);

/** What is wrong with a line, in words the person can act on. */
function lineProblem(l: Line, c: Choice): string | undefined {
  const [bill, postpone, writeOff] = [cents(c.bill), cents(c.postpone), cents(c.writeOff)];
  if ([bill, postpone, writeOff].some(Number.isNaN)) return 'Please enter amounts such as 100 or 100.50.';
  const rest = Math.round(l.openAmount * 100) - bill - postpone - writeOff;
  if (rest > 0) return `${(rest / 100).toFixed(2)} is left. Choose postpone or write off for it.`;
  if (rest < 0) return `This is ${(-rest / 100).toFixed(2)} more than the open amount.`;
  if (writeOff > 0 && !c.reason.trim()) return 'A write-off needs a reason.';
  return undefined;
}

type Props = { id: number; go: (to: string) => void; ask: (question?: string) => void; setContext: (c: Context) => void; home: [string, string] };

export function BillPage({ id, go, ask, setContext, home }: Props) {
  const [view, setView] = useState<BillView>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [text, setText] = useState('');
  const [byAi, setByAi] = useState(false);
  const [asking, setAsking] = useState<'Submit' | 'Approve' | 'Return' | 'Reject'>();
  const [log, setLog] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  // With `keep`, what the person has typed stays, as long as the open amount is still the same.
  const load = useCallback(async (keep?: BillView) => {
    const v = await get<BillView>(`/api/bills/${id}`);
    setView(v);
    const same = (l: Line) => keep?.lines.some((o) => o.entryId === l.entryId && o.openAmount === l.openAmount);
    setChoices((old) => Object.fromEntries(v.lines.map((l) => [l.entryId, (same(l) && old[l.entryId]) || toChoice(l)])));
    if (!keep) { setText(v.text?.text ?? ''); setByAi(v.text?.draftedByAi ?? false); }
    setConfirmed((old) => old.filter((k) => v.findings.some((f) => f.key === k)));
    setContext({
      title: v.bill.projectName, billId: id,
      ideas: v.canDecide ? ['Are the write-off reasons good enough?', 'Which findings should I look at?', 'What is the difference between return and reject?']
        : ['What blocks this bill?', 'Why does this bill need a confirmation?', 'How do I add a missing purchase order?', 'Should I postpone or write off?'],
    });
  }, [id, setContext]);
  useEffect(() => { load().catch((e: ApiError) => setProblem(e.message)); }, [load]);

  // Posting happens in the background, so look again while it is under way.
  const status = view?.bill.status;
  useEffect(() => {
    if (status !== 'Approved') return;
    const timer = setInterval(() => void load().catch(() => undefined), 3000);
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
        await load(view);
      } catch { setView({ ...view }); } // look again a little later
    }, 2000);
    return () => clearTimeout(timer);
  }, [view, accruing, accrued, id, load]);

  if (!view) return <main>{problem ? <Message kind="error">{problem}</Message> : <Loading>Loading the bill</Loading>}</main>;

  const { bill, lines, findings, history, canEdit, canDecide } = view;
  const show = (n: number) => money(n, bill.currency);
  const problems = Object.fromEntries(lines.map((l) => [l.entryId, lineProblem(l, choices[l.entryId]!)]));
  const changed = text !== (view.text?.text ?? '') || lines.some((l) => JSON.stringify(choices[l.entryId]) !== JSON.stringify(toChoice(l)));
  const valid = lines.length > 0 && Object.values(problems).every((p) => !p);
  const total = (key: 'bill' | 'postpone' | 'writeOff') => lines.reduce((sum, l) => sum + (cents(choices[l.entryId]![key]) || 0), 0) / 100;
  const openAmount = lines.reduce((sum, l) => sum + l.openAmount, 0);
  const of = (s: string) => findings.filter((f) => f.severity === s);
  const [blocks, questions, advice] = [of('Block'), of('Confirm'), of('Advice')];
  const isOpen = canEdit && status !== 'Submitted';
  const missing = questions.filter((f) => !confirmed.includes(f.key)).length;

  const run = async (work: () => Promise<string>, keep?: BillView) => {
    setBusy(true); setProblem(undefined); setNote(undefined);
    try { const text = await work(); await load(keep); setNote(text); return true; }
    catch (e) {
      setProblem((e as ApiError).message);
      if ([409, 422].includes((e as ApiError).status)) await load().catch(() => undefined);
    } finally { setBusy(false); if (!keep) scrollTo({ top: 0, behavior: 'smooth' }); }
  };

  const save = async () => {
    const { version } = await call<{ version: number }>('PUT', `/api/bills/${id}`, {
      expectedVersion: bill.version,
      text: text.trim() || null, draftedByAi: byAi && !!text.trim(),
      lines: lines.map((l) => { const c = choices[l.entryId]!; return { entryId: l.entryId, bill: Number(c.bill), postpone: Number(c.postpone), writeOff: Number(c.writeOff), reason: c.reason.trim() || null }; }),
    });
    return version;
  };
  const submit = () => run(async () => {
    setAsking(undefined);
    let version = bill.version;
    if (changed || view.needsSave) {
      version = await save();
      await load(); // so the screen is right even when the next step fails
    }
    const { needsApproval } = await post<{ needsApproval: boolean }>(`/api/bills/${id}/submit`, { version, confirmed });
    return needsApproval ? 'Submitted. Finance can see it now.' : 'Submitted. No approval is needed, so the bill is on its way to SAP.';
  });
  const decide = (decision: string, result: string) => run(async () => {
    setAsking(undefined);
    await post(`/api/bills/${id}/decision`, { version: bill.version, contentHash: bill.contentHash, decision, comment: comment.trim() || null });
    setComment('');
    return result;
  });
  const draft = async () => {
    // The draft is about the saved bill, so save first.
    if ((changed || view.needsSave) && !(await run(async () => `Saved as version ${await save()}.`, view))) return;
    let d: { text: string; byAi: boolean } | undefined;
    if (await run(async () => {
      d = await post<{ text: string; byAi: boolean }>('/assistant/draft', { billId: id });
      return d.byAi ? 'A draft is ready. Read it, change it if needed, then save.' : 'This is a plain text from the data, without the assistant. Read it, then save.';
    }, view) && d) { setText(d.text); setByAi(d.byAi); }
  };
  const accrue = (p: Pending) => run(async () => { await post(`/api/bills/${id}/accruals`, { itemId: p.itemId }); return 'Sent to SAP. The entry appears on this bill when SAP has booked it.'; }, view);
  const set = (entryId: string, part: Partial<Choice>) => setChoices((all) => ({ ...all, [entryId]: { ...all[entryId]!, ...part } }));

  const writeOff = total('writeOff');
  // Naming the reasons gives a small model a clear question. The server takes 500 characters.
  const words = [...new Set(reasons.map((l) => `"${l.reason}"`))].join(', ').slice(0, 400);
  const compare = reasons.length === 1 ? `Is ${words} a good enough reason for a write-off?` : `Are these good enough reasons for a write-off: ${words}?`;
  // The server decides. This only tells the person beforehand what will happen.
  const why = view.approval.everyBill ? 'Every bill needs an approval.' : writeOff > view.writeOffLimit ? `The write-off is above the limit of ${show(view.writeOffLimit)}.`
    : view.approval.writeOffPercent > 0 && writeOff * 100 > view.approval.writeOffPercent * openAmount ? `The write-off is more than ${view.approval.writeOffPercent}% of the open amount.` : undefined;
  const over = Math.max(0, writeOff - view.writeOffLimit);
  const reasons = lines.filter((l) => l.writeOff > 0);

  return (
    <>
      <div className="crumbs">
        <button className="icon" aria-label={`Back to ${home[1]}`} onClick={() => go(home[0])}><ArrowLeft size={18} /></button>
        <button className="link" onClick={() => go(home[0])}>{home[1]}</button><span aria-hidden="true">/</span><strong>{bill.projectName}</strong>
        <button className="pill" onClick={() => setLog(true)}><History size={16} aria-hidden="true" />Audit log <b>{history.length}</b></button>
      </div>
      <main>
        <section className="card">
          <div className="title">
            <div className="row"><h1>{bill.projectName}</h1><Status value={bill.status} text={canDecide ? 'Waiting for me' : undefined} /></div>
            <p>{bill.customerName} <code>{bill.projectId}</code></p>
            <p className="muted">
              Purchase order {bill.purchaseOrder ?? 'missing'}. Data as of {when(bill.dataAsOf)}.
              {bill.version > 0 && bill.requestedAt && ` Version ${bill.version} by ${bill.preparedBy}, ${day(bill.requestedAt)}.`}
              {status === 'Submitted' && bill.requestedAt && daysSince(bill.requestedAt) > 0 && <b className="bad"> Waiting {count(daysSince(bill.requestedAt), 'day')}.</b>}
            </p>
          </div>
          <dl className="stats">
            <div><dt>Write-off</dt><dd className={writeOff > 0 ? 'bad' : undefined} data-testid="total-write-off">{show(writeOff)}</dd><dd className="sub">{count(lines.filter((l) => (cents(choices[l.entryId]!.writeOff) || 0) > 0).length, 'entry', 'entries')}</dd></div>
            {canDecide
              ? <div><dt>Over the limit</dt><dd>{show(over)}</dd><dd className="sub">Limit {show(view.writeOffLimit)}{bill.businessUnit && ` for ${bill.businessUnit}`}</dd></div>
              : <div><dt>Postpone</dt><dd>{show(total('postpone'))}</dd><dd className="sub">Stays open in SAP</dd></div>}
            <div><dt>Share written off</dt><dd>{openAmount ? ((writeOff / openAmount) * 100).toFixed(1) : '0.0'}%</dd><dd className="sub">Of {show(openAmount)} open</dd></div>
            <div className="main"><dt>Bill</dt><dd data-testid="total-bill">{show(total('bill'))}</dd><dd className="sub">{bill.billingCurrency && bill.billingCurrency !== bill.currency ? `Billed in ${bill.billingCurrency} by SAP` : 'Without tax. SAP adds it'}</dd></div>
          </dl>
          {openAmount > 0 && <Split currency={bill.currency} parts={[['bill', 'Bill', total('bill')], ['postpone', 'Postpone', total('postpone')], ['writeOff', 'Write off', writeOff]]} />}
        </section>

        {problem && <Message kind="error">{problem}</Message>}
        {note && <Message kind="success">{note}</Message>}
        {bill.sapDocument && <Message kind="success">SAP document {bill.sapDocument}</Message>}
        {status === 'Returned' && bill.decisionComment && <Message kind="warning">Returned: {bill.decisionComment}</Message>}
        {status === 'Refused' && <Message kind="error">SAP refused the bill: {bill.postingMessage}</Message>}
        {bill.postingStatus === 'Person' && <Message kind="error">SAP did not give a clear answer. Someone in the billing team needs to check this bill. It is not sent again by itself.</Message>}

        {findings.length > 0 && (
          <section className="card part" aria-labelledby="checks">
            <div className="between"><h2 id="checks">Checks</h2><button className="ai" onClick={() => ask(blocks.length ? 'How do I fix what blocks this bill?' : questions.length ? 'What should I check before I confirm the findings?' : 'What do the findings on this bill mean?')}><Sparkles size={14} aria-hidden="true" />Explain</button></div>
            <ul className="findings">
              {blocks.map((f) => <li key={f.key}><span className="mark error" /><div>{f.entryId && <b>{f.entryId}: </b>}{f.message}<code>{f.rule}</code></div></li>)}
              {questions.map((f) => (
                <li key={f.key}>
                  {isOpen
                    ? <label><input type="checkbox" checked={confirmed.includes(f.key)} onChange={(e) => setConfirmed((c) => (e.target.checked ? [...c, f.key] : c.filter((k) => k !== f.key)))} /><span>{f.entryId && `${f.entryId}: `}{f.message}<code>{f.rule}</code></span></label>
                    : <><span className="mark warning" /><div>{f.entryId && <b>{f.entryId}: </b>}{f.message}<code>{f.rule}</code>{status === 'Submitted' && <small>Confirmed by {bill.preparedBy}</small>}</div></>}
                </li>
              ))}
              {advice.map((f) => <li key={f.key}><span className="mark info" /><div>{f.entryId && <b>{f.entryId}: </b>}{f.message}<code>{f.rule}</code></div></li>)}
            </ul>
          </section>
        )}

        {canDecide && reasons.length > 0 && (
          <section className="card part" aria-labelledby="reasons">
            <div className="between"><h2 id="reasons">Reasons from {bill.preparedBy.split(' ')[0]}</h2><button className="ai" onClick={() => ask(compare)}><Sparkles size={14} aria-hidden="true" />Compare with the policy</button></div>
            {reasons.map((l) => <p key={l.entryId}><b>{show(l.writeOff)}</b> on {l.text}: {l.reason}</p>)}
          </section>
        )}

        {view.pending.length > 0 && <NotBooked items={view.pending} currency={bill.currency} canAdd={isOpen} busy={busy} add={accrue} />}

        <section className="card" aria-labelledby="entries">
          <div className="between part"><h2 id="entries">Entries</h2><span className="muted">{count(lines.length, 'entry', 'entries')}</span></div>
          {lines.length === 0 && <p className="empty">There is nothing open to bill on this project.</p>}
          <ul className="entries">
            {lines.map((l) => {
              const c = choices[l.entryId]!;
              return (
                <li key={l.entryId} data-testid={l.entryId}>
                  <div className="what">
                    <strong>{l.text}</strong><code>{l.entryId}</code>
                    <small>{day(l.postingDate)}, {l.type === 'Time' ? `${l.quantity} hours × ${show(l.appliedRate ?? 0)}, ${l.grade}${l.workPackage ? `, ${l.workPackage}` : ''}` : l.type === 'Milestone' && l.dueOn ? `milestone, due ${day(l.dueOn)}` : l.type.toLowerCase()}</small>
                  </div>
                  <div className="open"><small>Open</small><b>{show(l.openAmount)}</b></div>
                  {isOpen ? (
                    <div className="amounts">
                      {(['bill', 'postpone', 'writeOff'] as const).map((k) => (
                        <label key={k}>{{ bill: 'Bill', postpone: 'Postpone', writeOff: 'Write off' }[k]}<input inputMode="decimal" value={c[k]} onChange={(e) => set(l.entryId, { [k]: e.target.value })} /></label>
                      ))}
                      {(cents(c.writeOff) > 0 || c.reason) && <label className="wide">Reason for write-off<input maxLength={200} value={c.reason} onChange={(e) => set(l.entryId, { reason: e.target.value })} /></label>}
                      {problems[l.entryId] && <p className="wide bad" role="alert">{problems[l.entryId]}</p>}
                    </div>
                  ) : (
                    <div className="amounts done">
                      <span><small>Bill</small>{show(l.bill)}</span><span><small>Postpone</small>{show(l.postpone)}</span><span className={l.writeOff ? 'bad' : undefined}><small>Write off</small>{show(l.writeOff)}</span>
                      {l.reason && <p className="wide muted">{l.reason}</p>}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </section>

        <div className="two">
          <Amounts data={view.money} currency={bill.currency} billingCurrency={bill.billingCurrency} totals={{ bill: total('bill'), postpone: total('postpone'), open: openAmount }} />
          <BillText value={text} set={setText} draft={draft} canEdit={isOpen} busy={busy || !valid} byAi={byAi} />
        </div>
      </main>

      {(isOpen || canDecide || (canEdit && status === 'Submitted')) && (
        <div className="bar" role="region" aria-label="Decision">
          <div className="sum"><small>{canDecide ? 'Write-off' : 'Bill'}</small><strong>{show(canDecide ? writeOff : total('bill'))}</strong></div>
          {busy && <Loading>Checking with SAP</Loading>}
          <div className="buttons">
            {isOpen && (
              <>
                <small className="muted">{blocks.length ? (changed ? 'Save to check again' : `${count(blocks.length, 'point')} to fix first`) : missing ? `${count(missing, 'point')} to confirm first` : ''}</small>
                <button className="second" disabled={busy || !valid || !(changed || view.needsSave)} onClick={() => run(async () => `Saved as version ${await save()}.`)}>Save</button>
                <button className="primary" disabled={busy || !valid || blocks.length > 0 || missing > 0} onClick={() => setAsking('Submit')}>{why ? 'Submit for approval' : 'Submit to SAP'}</button>
              </>
            )}
            {canEdit && status === 'Submitted' && <button className="second" disabled={busy} onClick={() => run(async () => { await save(); return 'Taken back. You can change it now.'; })}>Take back to change</button>}
            {canDecide && (
              <>
                <button className="danger" disabled={busy} onClick={() => setAsking('Reject')}>Reject</button>
                <button className="second" disabled={busy} onClick={() => setAsking('Return')}>Return for change</button>
                <button className="primary" disabled={busy} onClick={() => setAsking('Approve')}>Approve {show(total('bill'))}</button>
              </>
            )}
          </div>
        </div>
      )}

      {asking === 'Submit' && (
        <Dialog title="Final check" close={() => setAsking(undefined)}>
          <Summary data={view.money} currency={bill.currency} customer={bill.customerName} totals={{ bill: total('bill'), postpone: total('postpone'), writeOff, open: openAmount }} text={text} />
          <Message kind={why ? 'warning' : 'info'}>{why ? `${why} Finance has to approve before the bill goes to SAP.` : 'No approval is needed. The bill goes to SAP now.'}</Message>
          <div className="buttons"><button className="primary" onClick={submit}>{why ? 'Send to Finance' : 'Send to SAP'}</button></div>
        </Dialog>
      )}
      {asking && asking !== 'Submit' && (
        <Dialog title={asking === 'Approve' ? 'Approve the bill' : asking === 'Return' ? 'Return for change' : 'Reject the bill'} close={() => setAsking(undefined)}>
          <p>{asking === 'Approve' ? `${show(total('bill'))} for ${bill.customerName} goes to SAP.${writeOff > 0 ? ` ${show(writeOff)} is written off.` : ''}` : asking === 'Return' ? `${bill.preparedBy} can correct the bill and submit it again.` : 'The bill is closed and not sent to SAP. The entries stay open.'}</p>
          <label className="field">Comment for {bill.preparedBy}{asking === 'Approve' && ' (optional)'}<textarea maxLength={1000} rows={4} value={comment} onChange={(e) => setComment(e.target.value)} /></label>
          <div className="buttons">
            {asking === 'Approve' ? <button className="primary" onClick={() => decide('Approve', 'Approved. The bill is on its way to SAP.')}>Approve and send to SAP</button> : <button className={asking === 'Return' ? 'primary' : 'danger'} disabled={!comment.trim()} onClick={() => decide(asking, asking === 'Return' ? 'Returned to the preparer.' : 'Rejected.')}>{asking === 'Return' ? 'Return' : 'Reject'}</button>}
          </div>
        </Dialog>
      )}
      {log && (
        <Dialog title="Audit log" close={() => setLog(false)}>
          <ul className="log">{history.map((h, i) => <li key={i}><b>{actionText[h.action] ?? h.action}</b><small>{h.who}, {when(h.at)}{h.detail && `. ${h.detail}`}</small></li>)}</ul>
        </Dialog>
      )}
    </>
  );
}

const actionText: Record<string, string> = {
  Approve: 'Approved', Return: 'Returned', Reject: 'Rejected', ApprovalDenied: 'Approval refused', PostingPosted: 'Posted to SAP', PostingRefused: 'Refused by SAP',
  PostingLater: 'SAP not reached, will try again', PostingUnknown: 'No clear answer from SAP, will look it up', PostingPerson: 'A person needs to check with SAP',
};
