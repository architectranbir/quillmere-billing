import { Button, Checkbox, Input, MessageBar, MessageBarBody, Spinner, Textarea } from '@fluentui/react-components';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, call, day, get, money, post, when, type BillView, type Line } from './api';
import { Problem } from './App';
import { Status } from './Projects';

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

export function BillPage({ id, go }: { id: number; go: (to: string) => void }) {
  const [view, setView] = useState<BillView>();
  const [choices, setChoices] = useState<Record<string, Choice>>({});
  const [confirmed, setConfirmed] = useState<string[]>([]);
  const [comment, setComment] = useState('');
  const [problem, setProblem] = useState<string>();
  const [note, setNote] = useState<string>();
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const v = await get<BillView>(`/api/bills/${id}`);
    setView(v);
    setChoices(Object.fromEntries(v.lines.map((l) => [l.entryId, toChoice(l)])));
    setConfirmed((old) => old.filter((k) => v.findings.some((f) => f.key === k)));
    return v;
  }, [id]);
  useEffect(() => { load().catch((e: ApiError) => setProblem(e.message)); }, [load]);

  // Posting happens in the background, so look again while it is under way.
  const status = view?.bill.status;
  useEffect(() => {
    if (status !== 'Approved') return;
    const timer = setInterval(() => void load().catch(() => undefined), 3000);
    return () => clearInterval(timer);
  }, [status, load]);

  if (!view) return <main>{problem ? <Problem>{problem}</Problem> : <Spinner label="Loading the bill" />}</main>;

  const { bill, lines, findings, history, canEdit, canDecide } = view;
  const show = (n: number) => money(n, bill.currency);
  const problems = Object.fromEntries(lines.map((l) => [l.entryId, lineProblem(l, choices[l.entryId]!)]));
  const changed = lines.some((l) => JSON.stringify(choices[l.entryId]) !== JSON.stringify(toChoice(l)));
  const valid = lines.length > 0 && Object.values(problems).every((p) => !p);
  const total = (key: 'bill' | 'postpone' | 'writeOff') => lines.reduce((sum, l) => sum + (cents(choices[l.entryId]![key]) || 0), 0) / 100;
  const blocks = findings.filter((f) => f.severity === 'Block');
  const questions = findings.filter((f) => f.severity === 'Confirm');
  const advice = findings.filter((f) => f.severity === 'Advice');
  const isOpen = canEdit && status !== 'Submitted';

  const run = async (work: () => Promise<string>) => {
    setBusy(true); setProblem(undefined); setNote(undefined);
    try { const text = await work(); await load(); setNote(text); }
    catch (e) {
      setProblem((e as ApiError).message);
      if ([409, 422].includes((e as ApiError).status)) await load().catch(() => undefined);
    } finally { setBusy(false); }
  };

  const save = async () => {
    const { version } = await call<{ version: number }>('PUT', `/api/bills/${id}`, {
      expectedVersion: bill.version,
      lines: lines.map((l) => { const c = choices[l.entryId]!; return { entryId: l.entryId, bill: Number(c.bill), postpone: Number(c.postpone), writeOff: Number(c.writeOff), reason: c.reason.trim() || null }; }),
    });
    return version;
  };
  const submit = () => run(async () => {
    let version = bill.version;
    if (changed || view.needsSave) {
      version = await save();
      await load(); // so the screen is right even when the next step fails
    }
    await post(`/api/bills/${id}/submit`, { version, confirmed });
    return 'Submitted. The approver can see it now.';
  });
  const decide = (decision: string, text: string) => run(async () => {
    await post(`/api/bills/${id}/decision`, { version: bill.version, contentHash: bill.contentHash, decision, comment: comment.trim() || null });
    return text;
  });
  const set = (entryId: string, part: Partial<Choice>) => setChoices((all) => ({ ...all, [entryId]: { ...all[entryId]!, ...part } }));

  return (
    <main>
      <div className="stack">
        <div className="row"><h1>{bill.projectName}</h1><Status value={bill.status} /></div>
        <p className="muted">
          {bill.customerName}. Purchase order {bill.purchaseOrder ?? 'missing'}. Data as of {when(bill.dataAsOf)}.{bill.version > 0 && ` Version ${bill.version} by ${bill.preparedBy}.`}
        </p>
      </div>
      {problem && <Problem>{problem}</Problem>}
      {note && <MessageBar intent="success" layout="multiline" role="status"><MessageBarBody>{note}</MessageBarBody></MessageBar>}
      {bill.sapDocument && <MessageBar intent="success" layout="multiline"><MessageBarBody>SAP document {bill.sapDocument}</MessageBarBody></MessageBar>}
      {status === 'Returned' && bill.decisionComment && <MessageBar intent="warning" layout="multiline"><MessageBarBody>Returned: {bill.decisionComment}</MessageBarBody></MessageBar>}
      {status === 'Refused' && <Problem>SAP refused the bill: {bill.postingMessage}</Problem>}
      {bill.postingStatus === 'Person' && <Problem>SAP did not give a clear answer. Someone in the billing team needs to check this bill. It is not sent again by itself.</Problem>}

      <dl className="totals">
        <div><dt>Bill</dt><dd data-testid="total-bill">{show(total('bill'))}</dd></div>
        <div><dt>Postpone</dt><dd>{show(total('postpone'))}</dd></div>
        <div><dt>Write off</dt><dd data-testid="total-write-off">{show(total('writeOff'))}</dd></div>
        <div><dt>Write-off limit</dt><dd>{show(view.writeOffLimit)}</dd></div>
      </dl>

      {findings.length > 0 && (
        <section className="stack" aria-labelledby="checks">
          <h2 id="checks">Checks</h2>
          {blocks.map((f) => <Problem key={f.key}>{f.message}</Problem>)}
          {questions.map((f) => (isOpen
            ? <Checkbox key={f.key} label={`${f.entryId ? `${f.entryId}: ` : ''}${f.message}`} checked={confirmed.includes(f.key)} onChange={(_, d) => setConfirmed((c) => (d.checked ? [...c, f.key] : c.filter((k) => k !== f.key)))} />
            : <p key={f.key}>{f.entryId}: {f.message}{status === 'Submitted' && ' Confirmed by the preparer.'}</p>))}
          {advice.map((f) => <MessageBar key={f.key} intent="info" layout="multiline"><MessageBarBody>{f.message}</MessageBarBody></MessageBar>)}
        </section>
      )}

      <section className="stack" aria-labelledby="entries">
        <h2 id="entries">Entries</h2>
        {lines.length === 0 && <p>There is nothing open to bill on this project.</p>}
        <ul className="list">
          {lines.map((l) => {
            const c = choices[l.entryId]!;
            return (
              <li key={l.entryId} className="line" data-testid={l.entryId}>
                <div className="stack">
                  <strong>{l.text}</strong>
                  <span className="muted">{l.entryId}, {day(l.postingDate)}</span>
                  <span className="number">{l.type === 'Time' ? `${l.quantity} hours, ${l.grade}, ${show(l.appliedRate ?? 0)} an hour` : l.type}</span>
                  <span className="number">Open {show(l.openAmount)}</span>
                </div>
                {isOpen ? (
                  <div className="amounts">
                    {(['bill', 'postpone', 'writeOff'] as const).map((k) => (
                      <label key={k}>{{ bill: 'Bill', postpone: 'Postpone', writeOff: 'Write off' }[k]}
                        <Input inputMode="decimal" value={c[k]} onChange={(_, d) => set(l.entryId, { [k]: d.value })} />
                      </label>
                    ))}
                    {(cents(c.writeOff) > 0 || c.reason) && <label className="wide">Reason for write-off<Input maxLength={200} value={c.reason} onChange={(_, d) => set(l.entryId, { reason: d.value })} /></label>}
                    {problems[l.entryId] && <p className="wide bad" role="alert">{problems[l.entryId]}</p>}
                  </div>
                ) : (
                  <div className="stack number">
                    <span>Bill {show(l.bill)}</span>
                    {l.postpone > 0 && <span>Postpone {show(l.postpone)}</span>}
                    {l.writeOff > 0 && <span>Write off {show(l.writeOff)}: {l.reason}</span>}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {isOpen && (
        <div className="row">
          <Button appearance="primary" disabled={busy || !valid || blocks.length > 0 || questions.some((f) => !confirmed.includes(f.key))} onClick={submit}>Submit for approval</Button>
          <Button disabled={busy || !valid || !(changed || view.needsSave)} onClick={() => run(async () => `Saved as version ${await save()}.`)}>Save</Button>
          {busy && <Spinner size="tiny" label="Checking with SAP" />}
        </div>
      )}
      {canEdit && status === 'Submitted' && (
        <div className="row"><Button disabled={busy} onClick={() => run(async () => { await save(); return 'Taken back. You can change it now.'; })}>Take back to change</Button></div>
      )}
      {canDecide && (
        <section className="stack" aria-labelledby="decision">
          <h2 id="decision">Your decision</h2>
          <label className="field">Comment, needed to return or reject<Textarea maxLength={1000} value={comment} onChange={(_, d) => setComment(d.value)} /></label>
          <div className="row">
            <Button appearance="primary" disabled={busy} onClick={() => decide('Approve', 'Approved. The bill is on its way to SAP.')}>Approve {show(total('bill'))}</Button>
            <Button disabled={busy || !comment.trim()} onClick={() => decide('Return', 'Returned to the preparer.')}>Return for change</Button>
            <Button disabled={busy || !comment.trim()} onClick={() => decide('Reject', 'Rejected.')}>Reject</Button>
            {busy && <Spinner size="tiny" label="Checking with SAP" />}
          </div>
        </section>
      )}

      <Ask billId={id} />

      <section className="stack" aria-labelledby="history">
        <h2 id="history">History</h2>
        <ul className="list">
          {history.map((h, i) => <li key={i}>{actionText[h.action] ?? h.action} <span className="muted">{h.who}, {when(h.at)}{h.detail && `. ${h.detail}`}</span></li>)}
        </ul>
      </section>
      <div><Button appearance="subtle" onClick={() => go('/')}>Back to my projects</Button></div>
    </main>
  );
}

const actionText: Record<string, string> = {
  Approve: 'Approved', Return: 'Returned', Reject: 'Rejected', ApprovalDenied: 'Approval refused', PostingPosted: 'Posted to SAP', PostingRefused: 'Refused by SAP',
  PostingLater: 'SAP not reached, will try again', PostingUnknown: 'No clear answer from SAP, will look it up', PostingPerson: 'A person needs to check with SAP',
};

function Ask({ billId }: { billId: number }) {
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const ask = async () => {
    setBusy(true); setAnswer(undefined); setProblem(undefined);
    try { setAnswer((await post<{ answer: string }>('/assistant/ask', { billId, question })).answer); }
    catch (e) { setProblem((e as ApiError).message); }
    finally { setBusy(false); }
  };
  return (
    <section className="stack" aria-labelledby="assistant">
      <h2 id="assistant">Ask about this bill</h2>
      <form className="row" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
        <Input aria-label="Question" placeholder="Why does this bill need a confirmation?" maxLength={500} value={question} onChange={(_, d) => setQuestion(d.value)} style={{ flex: '1 1 260px' }} />
        <Button type="submit" disabled={busy || !question.trim()}>Ask</Button>
      </form>
      {busy && <Spinner size="tiny" label="Reading the bill" />}
      {answer && <p role="status">{answer}</p>}
      {problem && <Problem>{problem}</Problem>}
      <p className="muted">Answers come from an AI model and only explain. They never change the bill.</p>
    </section>
  );
}
