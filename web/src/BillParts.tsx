import { Sparkles } from 'lucide-react';
import { day, money, type Money, type Pending } from './api';
import { brand } from './brand';

/** Where the open amount goes, as one bar. */
export function Split({ parts, open, currency }: { parts: [string, string, number][]; open: number; currency: string }) {
  return (
    <div className="split">
      <div className="track" aria-hidden="true">{parts.map(([key, , n]) => n > 0 && <i key={key} className={key} style={{ flexGrow: n }} />)}</div>
      <dl><div><dt>To Bill</dt><dd>{money(open, currency)}</dd></div>{parts.map(([key, label, n]) => <div key={key}><dt><i className={key} aria-hidden="true" />{label}</dt><dd className={key}>{key === 'writeOff' && n > 0 && '–'}{money(n, currency)}</dd></div>)}</dl>
    </div>
  );
}

const share = (income: number, cost: number) => (income > 0 ? `${(((income - cost) / income) * 100).toFixed(1)}%` : 'Not available');

type Totals = { bill: number; postpone: number; open: number };

/** Tax, other currency, contract and margin. SAP calculates the final numbers. */
export function Amounts({ data: m, currency, billingCurrency, totals }: { data: Money; currency: string; billingCurrency: string | null; totals: Totals }) {
  const show = (n: number) => money(n, currency);
  const tax = m.taxPercentage === null ? undefined : Math.round(totals.bill * m.taxPercentage) / 100;
  const other = billingCurrency && billingCurrency !== currency ? billingCurrency : undefined;
  const income = totals.bill + totals.postpone;
  return (
    <section className="card part" aria-labelledby="amounts">
      <h2 id="amounts">Amounts</h2>
      <dl className="pairs">
        <div><dt>Net</dt><dd>{show(totals.bill)}</dd></div>
        <div><dt>Tax{m.taxDescription && `: ${m.taxDescription}, ${m.taxPercentage}%`}</dt><dd>{tax === undefined ? 'Not available' : show(tax)}</dd></div>
        <div className="strong"><dt>Total for the customer</dt><dd data-testid="total-with-tax">{tax === undefined ? 'Not available' : show(totals.bill + tax)}</dd></div>
        {other && (
          <div>
            <dt>In {other}{m.exchangeRate && m.exchangeDate && `, at ${m.exchangeRate} from ${m.exchangeSource}, ${day(m.exchangeDate)}`}</dt>
            <dd>{m.exchangeRate && tax !== undefined ? `About ${money((totals.bill + tax) * m.exchangeRate, other)}` : 'Not available'}</dd>
          </div>
        )}
        {m.isFixedPrice && m.contractValue !== null && <div><dt>Billed after this bill, of a contract of {show(m.contractValue)}</dt><dd>{show((m.billedToDate ?? 0) + totals.bill)}</dd></div>}
        <div>
          <dt>Margin on the open work{m.plannedMargin !== null && `, planned ${m.plannedMargin}%`}</dt>
          <dd>{m.openCost === null ? 'Not available' : share(income, m.openCost)}{m.openCost !== null && income < totals.open && <small>{share(totals.open, m.openCost)} without the write-off</small>}</dd>
        </div>
      </dl>
      <p className="muted">Tax and other currencies are estimates. SAP calculates the final amounts.</p>
    </section>
  );
}

/** Everything that matters about the bill, once more, before it leaves the hands of the manager. */
export function Summary({ data: m, currency, customer, totals, text }: { data: Money; currency: string; customer: string | null; totals: Totals & { writeOff: number }; text: string }) {
  const show = (n: number) => money(n, currency);
  return (
    <dl className="pairs">
      <div><dt>Customer</dt><dd>{customer}</dd></div>
      <div className="strong"><dt>Bill, without tax</dt><dd>{show(totals.bill)}</dd></div>
      {m.taxPercentage !== null && <div><dt>With tax, {m.taxDescription?.toLowerCase()}</dt><dd>{show(totals.bill + Math.round(totals.bill * m.taxPercentage) / 100)}</dd></div>}
      <div><dt>Postponed</dt><dd>{show(totals.postpone)}</dd></div>
      <div><dt>Written off, lost revenue</dt><dd className={totals.writeOff > 0 ? 'bad' : undefined}>{show(totals.writeOff)}</dd></div>
      <div><dt>Margin on the open work</dt><dd>{m.openCost === null ? 'Not available' : share(totals.bill + totals.postpone, m.openCost)}</dd></div>
      <div><dt>Text for the customer</dt><dd>{text.trim() || 'No text'}</dd></div>
    </dl>
  );
}

const progress: Record<string, string> = { Waiting: 'On its way to SAP', Working: 'On its way to SAP', Posted: 'Posted to SAP', Person: 'No clear answer from SAP. Support looks at it.' };

/** Costs that SAP knows about but that are not booked yet. */
export function NotBooked({ items, currency, canAdd, busy, add }: { items: Pending[]; currency: string; canAdd: boolean; busy: boolean; add: (item: Pending) => void }) {
  return (
    <section className="card part" aria-labelledby="pending">
      <div><h2 id="pending">Not booked yet</h2><p className="muted">An accrual books the cost now, so it can go on this bill.</p></div>
      <ul className="pending">
        {items.map((i) => (
          <li key={i.itemId}>
            <div>
              <b>{i.text}</b><code>{i.itemId}</code>
              <small>{i.type}{i.expectedOn && `, expected ${day(i.expectedOn)}`}{i.accrualStatus === 'Refused' && <span className="bad">. SAP refused it: {i.message}</span>}</small>
            </div>
            <b>{money(i.amount, currency)}</b>
            {i.accrualStatus && progress[i.accrualStatus] ? <span className="muted">{progress[i.accrualStatus]}</span>
              : canAdd && <button className="second" disabled={busy} aria-label={`Add accrual for ${i.text}`} onClick={() => add(i)}>Add accrual</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}

type TextProps = { value: string; set: (text: string) => void; save: () => void; changed: boolean; draft: () => void; canEdit: boolean; busy: boolean; byAi: boolean };

/** The text the customer reads. A draft never counts until a person has read and saved it. */
export function BillText({ value, set, save, changed, draft, canEdit, busy, byAi }: TextProps) {
  return (
    <section className="card part" aria-labelledby="bill-text">
      <div className="between"><h2 id="bill-text">Bill narrative</h2>{canEdit && <button className="ai" disabled={busy} onClick={draft}><Sparkles size={14} aria-hidden="true" />Draft with {brand.name}</button>}</div>
      {canEdit ? <textarea aria-labelledby="bill-text" rows={5} maxLength={1000} value={value} onChange={(e) => set(e.target.value)} /> : <p>{value || <span className="none">No text</span>}</p>}
      {canEdit && <div className="between"><small>{changed ? 'Not saved yet.' : 'The customer reads this text on the bill.'}</small><button className="second" disabled={busy || !changed} onClick={save}>Save Narrative</button></div>}
      {byAi && <p className="muted">{brand.name} wrote this draft. {canEdit ? 'Read it before you save.' : 'Read and saved by the preparer.'}</p>}
    </section>
  );
}
