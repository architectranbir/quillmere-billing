import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { count, day, money, type Line } from './api';
import { Dialog } from './ui';

export type Kind = 'bill' | 'writeOff' | 'postpone';
export const kinds: [Kind, string][] = [['bill', 'Bill'], ['writeOff', 'Write off'], ['postpone', 'Postpone']];
export const verb = Object.fromEntries(kinds) as Record<Kind, string>;
export const REASON = 200; // as long as the column in the database
export type Change = Pick<Line, 'entryId' | 'bill' | 'postpone' | 'writeOff' | 'reason'>;

export const hours = (l: Line) => (l.type === 'Time' ? l.quantity : 0);
export const h = (n: number) => `${Math.round(n * 100) / 100} h`;
export const part = (l: Line, amount: number) => (l.openAmount ? (hours(l) * amount) / l.openAmount : 0);
/** What mostly happens to a booking, for its label. */
export const kindOf = (l: Line): Kind => (l.writeOff > 0 && l.writeOff >= l.postpone ? 'writeOff' : l.postpone > 0 ? 'postpone' : 'bill');
const pence = (n: number) => Math.round(n * 100) / 100;

/** The whole booking, or a part of it. What is not written off or postponed is billed. */
export const treat = (l: Line, kind: Kind, amount = l.openAmount, reason = ''): Change => {
  const a = pence(amount);
  return { entryId: l.entryId, bill: kind === 'bill' ? l.openAmount : pence(l.openAmount - a), writeOff: kind === 'writeOff' ? a : 0, postpone: kind === 'postpone' ? a : 0, reason: kind === 'bill' ? null : reason.trim() || null };
};

type Props = { line: Line; currency: string; close: () => void; save: (change: Change, note: string) => Promise<boolean> };

export function Treatment({ line: l, currency, close, save }: Props) {
  const [kind, setKind] = useState<Kind>(kindOf(l));
  const moved = l.writeOff || l.postpone || l.openAmount;
  const [text, setText] = useState(String(l.type === 'Time' ? Math.round(part(l, moved) * 100) / 100 : moved));
  const [unit, setUnit] = useState<'h' | 'a'>(l.type === 'Time' ? 'h' : 'a');
  const [reason, setReason] = useState(l.reason ?? '');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const show = (n: number) => money(n, currency);
  const max = unit === 'h' ? hours(l) : l.openAmount;
  const n = /^\d+(\.\d{1,2})?$/.test(text.trim()) ? Number(text) : NaN;
  const wrong = kind !== 'bill' && !(n > 0 && n <= max) ? `Enter ${unit === 'h' ? 'hours' : 'an amount'} above 0 and up to ${unit === 'h' ? h(max) : show(max)}.` : undefined;
  const amount = kind === 'bill' ? 0 : wrong ? 0 : unit === 'a' ? n : n === max ? l.openAmount : pence((l.openAmount * n) / max);
  const noReason = kind !== 'bill' && !reason.trim();
  const size = l.type === 'Time' ? h(part(l, amount)) : show(amount);
  const swap = (to: 'h' | 'a') => { if (to === unit) return; setText(String(wrong ? (to === 'h' ? hours(l) : l.openAmount) : to === 'a' ? amount : Math.round(part(l, amount) * 100) / 100)); setUnit(to); };
  const step = (by: number) => setText(String(Math.min(max, Math.max(0, pence((n || 0) + by)))));
  const apply = async () => {
    setTried(true);
    if (wrong || noReason) return;
    setBusy(true);
    if (await save(treat(l, kind, amount, reason), kind === 'bill' ? `Billing ${l.type === 'Time' ? h(hours(l)) : show(l.openAmount)} in full.` : `${kind === 'writeOff' ? 'Wrote off' : 'Postponed'} ${size}.`)) close(); else setBusy(false);
  };
  return (
    <Dialog title={`Adjust booking ${day(l.postingDate)}`} sub={[l.text, l.grade, l.type === 'Time' ? `${h(hours(l))} at ${show(l.appliedRate ?? 0)} / h` : show(l.openAmount)].filter(Boolean).join(' · ')} close={close}
      foot={<><button className="quiet" onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={apply}>{kind === 'bill' ? 'Bill in Full' : `${verb[kind]} ${wrong ? '' : size}`}</button></>}>
      <fieldset className="choices three"><legend>Treatment</legend>{kinds.map(([k, label]) => <label key={k}><input type="radio" name="treatment" checked={kind === k} onChange={() => setKind(k)} />{label}</label>)}</fieldset>
      {kind !== 'bill' && (
        <>
          <div className="field"><b id="how-much">{verb[kind]} {unit === 'h' ? 'hours' : 'amount'}</b>
            <div className="row">
              <span className="stepper"><button aria-label="Less" disabled={!(n > 0)} onClick={() => step(-1)}><Minus size={14} /></button><input aria-labelledby="how-much" inputMode="decimal" value={text} aria-invalid={!!wrong} onChange={(e) => setText(e.target.value)} />{unit === 'h' && <i>h</i>}<button aria-label="More" disabled={n >= max} onClick={() => step(1)}><Plus size={14} /></button></span>
              <span className="muted">of {unit === 'h' ? `${h(max)} booked` : show(max)}</span>
              {l.type === 'Time' && <span className="tabs small" role="group" aria-label="Unit"><button aria-pressed={unit === 'h'} onClick={() => swap('h')}>Hours</button><button aria-pressed={unit === 'a'} onClick={() => swap('a')}>Amount</button></span>}
            </div>
            {wrong && <small className="bad" role="alert">{wrong}</small>}
          </div>
          <dl className="pair-boxes"><div className="main"><dt>Bill Now</dt><dd>{show(l.openAmount - amount)}</dd>{l.type === 'Time' && <dd className="sub">{h(hours(l) - part(l, amount))}</dd>}</div>
            <div className={kind === 'postpone' ? 'stays' : 'lost'}><dt>{kind === 'postpone' ? 'Stays in WIP' : 'Written Off'}</dt><dd>{show(amount)}</dd>{l.type === 'Time' && <dd className="sub">{h(part(l, amount))}</dd>}</div></dl>
          <Reason value={reason} set={setReason} missing={tried && noReason} />
        </>
      )}
    </Dialog>
  );
}

function Reason({ value, set, missing }: { value: string; set: (t: string) => void; missing: boolean }) {
  return <label className="field"><span><b>Reason</b> <small>Required</small></span><textarea aria-label="Reason" rows={3} maxLength={REASON} value={value} aria-invalid={missing} onChange={(e) => set(e.target.value)} />
    <span className="between"><small className="bad" role={missing ? 'alert' : undefined}>{missing && 'Enter a reason.'}</small><small>{value.length} / {REASON}</small></span></label>;
}

/** One treatment and one reason for several bookings. */
export function Bulk({ lines, kind, currency, close, save }: { lines: Line[]; kind: 'writeOff' | 'postpone'; currency: string; close: () => void; save: (changes: Change[], note: string) => Promise<boolean> }) {
  const [reason, setReason] = useState('');
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState(false);
  const total = lines.reduce((s, l) => s + l.openAmount, 0), time = lines.reduce((s, l) => s + hours(l), 0);
  const size = time ? h(time) : money(total, currency);
  const apply = async () => {
    setTried(true);
    if (!reason.trim()) return;
    setBusy(true);
    if (await save(lines.map((l) => treat(l, kind, l.openAmount, reason)), `${kind === 'writeOff' ? 'Wrote off' : 'Postponed'} ${size} on ${count(lines.length, 'booking')}.`)) close(); else setBusy(false);
  };
  return (
    <Dialog title={`${verb[kind]} ${count(lines.length, 'booking')}`} sub={`${time ? `${h(time)} · ` : ''}${money(total, currency)}. ${kind === 'writeOff' ? 'The amount is lost for good.' : 'The amount stays in WIP.'}`} close={close}
      foot={<><button className="quiet" onClick={close}>Cancel</button><button className="primary" disabled={busy} onClick={apply}>{verb[kind]} {size}</button></>}>
      <Reason value={reason} set={setReason} missing={tried && !reason.trim()} />
    </Dialog>
  );
}
