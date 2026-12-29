import { Ban, Check, ChevronDown, HelpCircle, Minus } from 'lucide-react';
import { useState } from 'react';
import { count, money, type BillView, type Finding, type Pending } from './api';
import { Amounts, BillText, NotBooked } from './BillParts';
import { brand } from './brand';

type State = 'blocked' | 'confirm' | 'passed' | 'none';
type Step = { id: string; name: string; rules: string[]; passed: string; applies?: boolean; findings: Finding[]; state: State };
const word: Record<State, string> = { blocked: 'Blocked', confirm: 'To confirm', passed: 'Passed', none: 'Not applicable' };
const mark = { blocked: Ban, confirm: HelpCircle, passed: Check, none: Minus };

/** The checks in the order of the page. The rules service decides what is wrong. This only puts its findings under a heading. */
export function stepsOf(view: BillView, confirmed: string[]): Step[] {
  const { bill: b, money: m } = view;
  const firm = b.isMemberFirm;
  const list: Omit<Step, 'findings' | 'state'>[] = [
    { id: 'amount', name: 'Amount and bookings', rules: ['L01', 'L02', 'L03', 'L04', 'L05', 'L06', 'L07', 'F01', 'T01', 'T02', 'T03'], passed: 'Every booking is billed, written off or postponed, and the totals agree.' },
    { id: 'currency', name: 'Billing currency', rules: ['B04'], passed: `Project and bill are in ${b.currency}.` },
    { id: 'tax', name: 'Sales tax', rules: ['B07', 'B08'], passed: m.taxDescription ? `${m.taxDescription}, ${m.taxPercentage}%.` : 'The tax code is known.' },
    { id: 'text', name: 'Bill narrative', rules: ['N01', 'N02'], passed: 'The narrative agrees with the amount of the bill.' },
    { id: 'order', name: 'Billing email and PO / reference', rules: ['B01', 'B02'], passed: [b.billingEmail, b.purchaseOrder].filter(Boolean).join(' · ') || 'Both are in SAP.' },
    { id: 'firm', name: 'Member firm billing', rules: ['B05'], applies: firm !== false, passed: b.endClient ? `End client ${b.endClient}.` : 'The end client is known.' },
    { id: 'code', name: 'Receiving engagement code', rules: ['B06'], applies: firm !== false, passed: b.receivingCode ?? 'The code is in SAP.' },
    { id: 'fixed', name: 'Fixed price', rules: ['F02'], applies: m.isFixedPrice, passed: 'The bill stays inside the contract value.' },
    { id: 'block', name: 'Billing block in SAP', rules: ['B03'], passed: 'SAP has no billing block on this project.' },
    { id: 'costs', name: 'Costs not booked yet', rules: ['A01'], passed: view.pending.length ? 'The open costs are below the limit or on their way to SAP.' : 'No cost is waiting to be booked.' },
  ];
  const known = list.flatMap((s) => s.rules);
  const rest = view.findings.filter((f) => !known.includes(f.rule));
  if (rest.length) list.push({ id: 'other', name: 'Other checks', rules: rest.map((f) => f.rule), passed: '' }); // a new rule is never lost
  return list.map((s) => {
    const findings = view.findings.filter((f) => s.rules.includes(f.rule));
    const state: State = findings.some((f) => f.severity === 'Block') ? 'blocked' : findings.some((f) => f.severity === 'Confirm' && !confirmed.includes(f.key)) ? 'confirm' : s.applies === false && !findings.length ? 'none' : 'passed';
    return { ...s, findings, state };
  });
}

type Props = {
  view: BillView; confirmed: string[]; confirm: (keys: string[], on: boolean) => void; locked: boolean; busy: boolean; checkAgain: () => void; toWip: () => void;
  text: string; setText: (t: string) => void; saveText: () => void; draft: () => void; byAi: boolean; accrue: (p: Pending) => void;
};

export function Checks({ view, confirmed, confirm, locked, busy, checkAgain, toWip, text, setText, saveText, draft, byAi, accrue }: Props) {
  const [details, setDetails] = useState(false);
  const steps = stepsOf(view, confirmed);
  const open = steps.filter((s) => s.state === 'blocked' || s.state === 'confirm');
  const first = open[0], n = (s: State) => steps.filter((x) => x.state === s).length;
  const total = (k: 'bill' | 'postpone' | 'openAmount') => view.lines.reduce((sum, l) => sum + l[k], 0);
  const Mark = ({ s }: { s: State }) => { const Icon = mark[s]; return <span className={`disc ${s}`}><Icon size={13} aria-hidden="true" /></span>; };
  return (
    <>
      <div><h1>Bill context validation</h1><p className="lead">{brand.name} runs every check on this bill and stops when one needs you. Fix it here where you can, or request the change from its owner.</p></div>
      <section className="card part" aria-label="Progress">
        <div className="between"><div className="row"><Mark s={first?.state ?? 'passed'} /><div><h3>{first ? `${first.name} needs you` : 'All checks are done'}</h3><p>{first ? 'Resolve what is open below.' : 'The bill can go on.'}</p></div></div>
          <span className="row"><span className="muted">{steps.length - open.length} of {steps.length}</span><button className="link" aria-expanded={details} onClick={() => setDetails(!details)}>{details ? 'Hide' : 'Show'} Details <ChevronDown size={14} aria-hidden="true" /></button></span></div>
        <div className="ticks" aria-hidden="true">{steps.map((s) => <i key={s.id} className={s.state} />)}</div>
        <p className="row counts">{(['blocked', 'confirm', 'passed', 'none'] as const).map((s) => <span key={s}><b>{n(s)}</b> {word[s]}</span>)}</p>
        {details && <ul className="checklist">{steps.map((s) => <li key={s.id}><Mark s={s.state} /><div><b>{s.name}</b><small>{s.state === 'none' ? 'Does not apply to this project.' : s.findings.length ? s.findings.map((f) => f.message).join(' ') : s.passed}</small></div><span className={`word ${s.state}`}>{word[s.state]}</span></li>)}</ul>}
      </section>
      {open.length > 0 && (
        <section className="card" aria-labelledby="needs">
          <div className="between needs-head"><h2 id="needs">Needs you</h2><span className="amber">{count(open.length, 'check')}</span></div>
          {open.map((s) => {
            const asks = s.findings.filter((f) => f.severity === 'Confirm' && !confirmed.includes(f.key)), stops = s.findings.filter((f) => f.severity === 'Block');
            const onLine = [...asks, ...stops].some((f) => f.entryId);
            return (
              <article key={s.id} className="need" aria-label={s.name}><Mark s={s.state} />
                <div><div className="between"><h3>{s.name} <code>{[...new Set([...stops, ...asks].map((f) => f.rule))].join(', ')} · {stops.length ? 'Blocks the bill' : 'Flag & confirm'}</code></h3><span className={`word ${s.state}`}>{stops.length ? 'Blocked' : 'Needs confirmation'}</span></div>
                  {[...stops, ...asks].map((f) => <p key={f.key}>{f.entryId && <b>{view.lines.find((l) => l.entryId === f.entryId)?.text ?? f.entryId} ({f.entryId}): </b>}{f.message}</p>)}
                  {!locked && <div className="row">
                    {!stops.length && <button className="primary" disabled={busy} onClick={() => confirm(asks.map((f) => f.key), true)}>Confirm{asks.length > 1 ? ` All ${asks.length}` : ''}</button>}
                    {onLine && <button className="second" onClick={toWip}>Go to WIP Review</button>}
                    {stops.length > 0 && !onLine && s.id !== 'text' && <button className="second" disabled={busy} onClick={checkAgain}>Check SAP Again</button>}
                  </div>}</div>
              </article>
            );
          })}
        </section>
      )}
      {steps.some((s) => s.findings.some((f) => confirmed.includes(f.key))) && !locked && (
        <section className="card part" aria-labelledby="sure"><h2 id="sure">Confirmed by you</h2>
          {steps.flatMap((s) => s.findings).filter((f) => confirmed.includes(f.key)).map((f) => <div key={f.key} className="between"><span>{f.entryId && `${f.entryId}: `}{f.message}</span><button className="link" onClick={() => confirm([f.key], false)}>Undo</button></div>)}</section>
      )}
      {view.pending.length > 0 && <NotBooked items={view.pending} currency={view.bill.currency} canAdd={!locked} busy={busy} add={accrue} />}
      <div className="two">
        <BillText value={text} set={setText} save={saveText} changed={text.trim() !== (view.text?.text ?? '')} draft={draft} canEdit={!locked} busy={busy} byAi={byAi} />
        <Amounts data={view.money} currency={view.bill.currency} billingCurrency={view.bill.billingCurrency} totals={{ bill: total('bill'), postpone: total('postpone'), open: total('openAmount') }} />
      </div>
    </>
  );
}

/** What was sent to SAP, step by step, and the document it became. */
export function SapDocument({ view }: { view: BillView }) {
  const { bill: b, lines, money: m, history } = view;
  const show = (n: number) => money(n, b.currency);
  const billed = lines.filter((l) => l.bill > 0), net = billed.reduce((s, l) => s + l.bill, 0);
  const tax = m.taxPercentage === null ? undefined : Math.round(net * m.taxPercentage) / 100;
  const by = history.findLast((e) => e.action === 'Approve');
  const posted = b.status === 'Posted';
  const items = [...Map.groupBy(billed, (l) => `${l.grade ?? l.type}|${l.workPackage ?? l.element ?? ''}`)];
  const at = history.findLast((e) => e.action === 'PostingPosted')?.at;
  const step = (state: 'passed' | 'confirm', no: number, title: string, value: string, sub: string) => (
    <li className={state}><span className="row"><span className={`disc ${state}`}>{state === 'passed' ? <Check size={12} aria-hidden="true" /> : no}</span>{title}</span><b>{value}</b><small>{sub}</small></li>);
  return (
    <>
      <ol className="card tracker" aria-label="Progress in SAP">
        {step('passed', 1, 'Write-Off Approval', by ? 'Approved' : 'Not needed', by ? `By ${by.who}` : 'The write-off is inside the limit')}
        {step('passed', 2, 'Billing Document Request', 'Sent', `Version ${b.version} by ${b.preparedBy}`)}
        {step(posted ? 'passed' : 'confirm', 3, 'Billing Document in SAP', b.sapDocument ?? 'Awaiting SAP', posted ? 'Posted' : 'This page updates by itself')}
      </ol>
      <section className="card document" aria-labelledby="doc">
        <div className="between part"><div><h2 id="doc">Billing Document</h2><span className={`tag round ${posted ? 'success' : 'warning'}`}>{posted ? 'Posted to SAP' : 'Awaiting SAP'}</span></div>
          <div className="right"><small>Document Number</small><p><code className="big">{b.sapDocument ?? '—'}</code></p></div></div>
        <dl className="facts part"><div><dt>Payer</dt><dd>{b.customerName}</dd><dd><code>{b.customerId}</code></dd></div><div><dt>Billing Date</dt><dd>{at ? new Date(at).toLocaleDateString('en-GB').replaceAll('/', '.') : '—'}</dd></div><div><dt>Customer Reference</dt><dd>{b.purchaseOrder ?? '—'}</dd></div><div className="right"><dt>Net Value</dt><dd className="big">{show(net)}</dd></div></dl>
        <dl className="facts part"><div><dt>Billing Email</dt><dd>{b.billingEmail ?? '—'}</dd></div><div><dt>Currency</dt><dd>{b.billingCurrency ?? b.currency}</dd></div>{b.isMemberFirm && <><div><dt>End Client</dt><dd>{b.endClient}</dd></div><div><dt>Receiving Engagement Code</dt><dd>{b.receivingCode}</dd></div></>}</dl>
        {view.text && <div className="part"><small>Narrative</small><p>{view.text.text}</p></div>}
        <table className="bookings items"><thead><tr><th>Description · Work Package</th><th className="right">Billed Quantity</th><th className="right">Net Value</th></tr></thead>
          <tbody>{items.map(([k, list]) => { const time = list.reduce((s, l) => s + (l.type === 'Time' && l.openAmount ? (l.quantity * l.bill) / l.openAmount : 0), 0); return <tr key={k}><td>{list[0]!.grade ?? list[0]!.type}<small>{k.split('|')[1]}</small></td><td className="right">{time ? `${Math.round(time * 100) / 100} H` : '—'}</td><td className="right"><b>{show(list.reduce((s, l) => s + l.bill, 0))}</b></td></tr>; })}</tbody>
          <tfoot><tr><td colSpan={2}>Net Value</td><td className="right">{show(net)}</td></tr><tr><td colSpan={2}>Tax{m.taxDescription && ` · ${m.taxDescription}, ${m.taxPercentage}%`}</td><td className="right">{tax === undefined ? 'Not available' : show(tax)}</td></tr><tr className="sum-row"><td colSpan={2}>Total</td><td className="right">{tax === undefined ? 'Not available' : show(net + tax)}</td></tr></tfoot></table>
        <p className="part muted">Tax is an estimate. SAP calculates the final amount.</p>
      </section>
    </>
  );
}
