import { AlertTriangle, Check, ChevronDown, Info, Search, XCircle } from 'lucide-react';
import { useState } from 'react';
import { count, day, money, type BillView, type Finding, type Line } from './api';
import { AiCard } from './Ai';
import { Split } from './BillParts';
import { brand } from './brand';
import { Bulk, h, hours, kindOf, part, treat, Treatment, verb, type Change, type Kind } from './Treat';
import { Pick } from './ui';

export type Save = (changes: Change[], note: string) => Promise<boolean>;
type Props = { view: BillView; locked: boolean; busy: boolean; save: Save; confirmed: string[]; confirm: (keys: string[], on: boolean) => void };

// Short names for the chips. What a rule says and how strict it is comes from the rules service.
const short: Record<string, string> = { L01: 'Rate above cap', L02: 'Rate differs', L03: 'Unstaffed', L04: 'Not chargeable', L05: 'Aged', L06: 'Postponed often', L07: 'Not in plan', F01: 'Not due yet' };
export const ruleName = (f: Finding) => short[f.rule] ?? f.rule;
const level = { Block: ['error', 'Will block', XCircle], Confirm: ['warning', 'To confirm', AlertTriangle], Advice: ['info', 'Worth a look', Info] } as const;
export const Level = ({ of }: { of: Finding['severity'] }) => { const [tone, text, Icon] = level[of]; return <span className={`tag round ${tone}`}><Icon size={13} aria-hidden="true" />{text}</span>; };

export const lineFindings = (view: BillView) => {
  const by = new Map<string, Finding[]>();
  for (const f of view.findings) if (f.entryId) by.set(f.rule, [...(by.get(f.rule) ?? []), f]);
  const rank = { Block: 0, Confirm: 1, Advice: 2 };
  return [...by.values()].sort((a, b) => rank[a[0]!.severity] - rank[b[0]!.severity]);
};
const total = (lines: Line[], k: 'bill' | 'postpone' | 'writeOff' | 'openAmount') => lines.reduce((s, l) => s + l[k], 0);

export function WipSummary({ view, locked, busy, save, confirmed, confirm }: Props) {
  const { lines, bill, money: m } = view;
  const show = (n: number) => money(n, bill.currency);
  const [open, setOpen] = useState<string[]>(() => lineFindings(view).slice(0, 1).map((g) => g[0]!.rule));
  const [undo, setUndo] = useState<Record<string, { lines: Change[]; keys: string[]; group: Finding[] }>>({});
  const [taking, setTaking] = useState<{ rule: string; kind: Kind }>();
  // A decision can settle its finding, and the rules service then no longer reports it. It stays here with its Undo.
  const found = lineFindings(view);
  const groups = [...found, ...Object.values(undo).map((u) => u.group).filter((g) => !found.some((x) => x[0]!.rule === g[0]!.rule))];
  const [billed, later, lost, all] = [total(lines, 'bill'), total(lines, 'postpone'), total(lines, 'writeOff'), total(lines, 'openAmount')];
  const margin = (income: number) => (m.openCost === null || income <= 0 ? undefined : ((income - m.openCost) / income) * 100);
  const [now, full] = [margin(billed + later), margin(all)];

  const choose = async (group: Finding[], kind: Kind) => {
    const rule = group[0]!.rule, mine = lines.filter((l) => group.some((f) => f.entryId === l.entryId));
    const before = { lines: mine.map(({ entryId, bill, postpone, writeOff, reason }) => ({ entryId, bill, postpone, writeOff, reason })), keys: confirmed, group };
    const why = `${ruleName(group[0]!)} (${rule})`;
    const [amount, time] = [total(mine, 'openAmount'), mine.reduce((s, l) => s + hours(l), 0)];
    const done = `${{ bill: 'Billing', postpone: 'Postponed', writeOff: 'Wrote off' }[kind]} ${time ? h(time) : show(amount)} on ${count(mine.length, 'booking')} · ${why}.`;
    setTaking({ rule, kind });
    const saved = await save(mine.map((l) => treat(l, kind, l.openAmount, why)), done);
    setTaking(undefined);
    if (!saved) return;
    if (group[0]!.severity === 'Confirm') confirm(group.map((f) => f.key), kind === 'bill');
    setUndo((u) => ({ ...u, [rule]: before }));
  };
  const back = async (rule: string) => {
    const old = undo[rule]!;
    if (!(await save(old.lines, 'Decision undone.'))) return;
    const keys = groups.find((g) => g[0]!.rule === rule)?.map((f) => f.key) ?? [];
    confirm(keys, false); confirm(old.keys.filter((k) => keys.includes(k)), true);
    setUndo(({ [rule]: _, ...rest }) => rest);
  };

  return (
    <>
      <AiCard title={`${brand.name}'s summary`} billId={bill.billId} summary={view.summary}
        points={[...new Set(view.findings.filter((f) => f.severity !== 'Block').map((f) => f.message))].join(' ')}>
        <div className="goes"><h4>Where the open WIP goes</h4>
          <Split currency={bill.currency} open={all} parts={[['bill', 'Bill', billed], ['postpone', 'Postpone', later], ['writeOff', 'Write Off', lost]]} /></div>
        <dl className="effects">
          <div><dt>Revenue Effect</dt><dd>{lost ? `–${show(lost)}` : show(0)}</dd><dd className="sub">{lost ? 'Lost for good · written off' : 'Nothing written off'} · {later ? `${show(later)} deferred` : 'Nothing deferred'}</dd></div>
          <div><dt>Margin on Open Work</dt><dd>{now === undefined ? 'Not available' : `${now.toFixed(1)}%`}</dd><dd className="sub">{now !== undefined && full !== undefined ? `${full.toFixed(1)}% if billed in full · ${(now - full).toFixed(1).replace('-', '–')} pts` : 'SAP has no cost for this work'}{m.plannedMargin !== null && ` · planned ${m.plannedMargin}%`}</dd></div>
        </dl>
      </AiCard>
      <section className="card" aria-labelledby="decisions">
        <div className="between part"><h2 id="decisions">{count(groups.length, 'decision')}</h2>{groups.length > 0 && <button className="link soft" onClick={() => setOpen(open.length === groups.length ? [] : groups.map((g) => g[0]!.rule))}>{open.length === groups.length ? 'Collapse All' : 'Expand All'}</button>}</div>
        {groups.length === 0 && <p className="empty">No booking needs a decision. Check the bookings in the table, then continue.</p>}
        {groups.map((group) => {
          const f = group[0]!, isOpen = open.includes(f.rule), mine = lines.filter((l) => group.some((g) => g.entryId === l.entryId));
          const amount = total(mine, 'openAmount'), time = mine.reduce((s, l) => s + hours(l), 0);
          const whole = (k: Kind) => mine.every((l) => l[k] === l.openAmount);
          const sure = f.severity !== 'Confirm' || group.every((g) => confirmed.includes(g.key));
          const messages = [...new Set(group.map((g) => g.message))];
          const picked: Kind | undefined = taking?.rule === f.rule ? taking.kind : whole('writeOff') ? 'writeOff' : whole('postpone') ? 'postpone' : whole('bill') && (sure && f.severity === 'Confirm' || undo[f.rule]) ? 'bill' : undefined;
          return (
            <article key={f.rule} className="decision" aria-label={ruleName(f)}>
              <div className="between"><span className="row"><Level of={f.severity} /><small>{f.rule} {ruleName(f)}</small></span>
                <span className="right"><b>{show(amount)}</b>{time > 0 && <small>{h(time)}</small>}</span>
                <button className="icon" aria-expanded={isOpen} aria-label={`${isOpen ? 'Hide' : 'Show'} ${ruleName(f)}`} onClick={() => setOpen((o) => (isOpen ? o.filter((r) => r !== f.rule) : [...o, f.rule]))}><ChevronDown size={16} /></button></div>
              <h3>{ruleName(f)}</h3><p>{count(mine.length, 'booking')}. {messages.length === 1 ? messages[0] : `${messages[0]} ${messages.length - 1} more like this.`}</p>
              {isOpen && (
                <>
                  <div className="choices three" role="radiogroup" aria-label={`Decision for ${ruleName(f)}`}>
                    {([['writeOff', 'Write off', `–${show(amount)} · not billed`], ['bill', f.severity === 'Confirm' ? 'Confirm and bill' : 'Bill now', f.severity === 'Block' ? `Keeps ${show(amount)} · still blocks the bill` : f.severity === 'Confirm' ? `Bills ${show(amount)} · you confirm it is right` : `Bills ${show(amount)}`], ['postpone', 'Postpone', `${show(amount)} stays in WIP`]] as [Kind, string, string][]).map(([k, label, sub]) => (
                      <label key={k}><input type="radio" name={`d-${f.rule}`} checked={picked === k} disabled={locked || busy} onChange={() => choose(group, k)} /><span>{label}<small>{sub}</small></span></label>
                    ))}
                  </div>
                  <div className="between"><details><summary>{count(mine.length, 'booking')}</summary><ul>{mine.map((l) => <li key={l.entryId}>{day(l.postingDate)} · {l.text} · {show(l.openAmount)} <code>{l.entryId}</code></li>)}</ul></details>
                    {picked && !taking && <span className="row"><span className="good"><Check size={15} aria-hidden="true" /> Applied</span>{undo[f.rule] && !locked && <button className="link" disabled={busy} onClick={() => back(f.rule)}>Undo</button>}</span>}</div>
                </>
              )}
            </article>
          );
        })}
      </section>
    </>
  );
}

const monthOf = (l: Line) => l.postingDate.slice(0, 7);
const monthName = (m: string) => new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(new Date(`${m}-01`));

export function WipTable({ view, locked, busy, save }: Props) {
  const { lines, bill } = view;
  const show = (n: number) => money(n, bill.currency);
  const [text, setText] = useState('');
  const [grade, setGrade] = useState('');
  const [month, setMonth] = useState('');
  const [by, setBy] = useState('package');
  const [chip, setChip] = useState('all');
  const [ticked, setTicked] = useState<string[]>([]);
  const [edit, setEdit] = useState<Line>();
  const [bulk, setBulk] = useState<'writeOff' | 'postpone'>();
  const of = (l: Line) => view.findings.filter((f) => f.entryId === l.entryId);
  const has = (l: Line, ...rules: string[]) => of(l).some((f) => rules.includes(f.rule));
  const chips: [string, string, (l: Line) => boolean][] = [
    ['all', 'All', () => true], ['unstaffed', 'Unstaffed', (l) => has(l, 'L03')], ['findings', 'With findings', (l) => of(l).length > 0], ['adjusted', 'Adjusted', (l) => l.bill !== l.openAmount],
    ['full', 'Bill in full', (l) => l.bill === l.openAmount], ['aged', 'Aged or postponed', (l) => has(l, 'L05', 'L06')],
  ];
  const base = lines.filter((l) => `${l.text} ${l.entryId} ${l.grade ?? ''} ${l.workPackage ?? ''}`.toLowerCase().includes(text.trim().toLowerCase()) && (!grade || (l.grade ?? l.type) === grade) && (!month || monthOf(l) === month));
  const rows = base.filter(chips.find(([k]) => k === chip)![2]);
  const key = (l: Line) => (by === 'package' ? l.workPackage ?? l.element ?? 'Other' : by === 'grade' ? l.grade ?? l.type : by === 'type' ? l.type : 'All bookings');
  const groups = [...Map.groupBy(rows, key)];
  const tickable = rows.map((l) => l.entryId), chosen = lines.filter((l) => ticked.includes(l.entryId) && tickable.includes(l.entryId));
  const time = chosen.reduce((s, l) => s + hours(l), 0), size = time ? h(time) : show(total(chosen, 'openAmount'));
  const options = (value: (l: Line) => string) => [...new Set(lines.map(value))].sort().map((v) => ({ value: v, label: v, count: lines.filter((l) => value(l) === v).length }));
  const tick = (ids: string[], on: boolean) => setTicked((t) => (on ? [...new Set([...t, ...ids])] : t.filter((i) => !ids.includes(i))));
  const billAll = async () => { if (await save(chosen.map((l) => treat(l, 'bill')), `Billing ${size} on ${count(chosen.length, 'booking')}.`)) setTicked([]); };

  return (
    <section className="card" aria-labelledby="entries">
      <div className="part"><h2 id="entries">Billing element line items</h2></div>
      <div className="tools">
        <div className="filters tight">
          <span className="search grow"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Search bookings" placeholder="Search bookings" value={text} onChange={(e) => setText(e.target.value)} /></span>
          <Pick inline label="Grade" value={grade} set={setGrade} options={[{ value: '', label: 'All grades' }, ...options((l) => l.grade ?? l.type)]} />
          <Pick inline label="Date" value={month} set={setMonth} options={[{ value: '', label: 'All dates' }, ...options(monthOf).map((o) => ({ ...o, label: monthName(o.value) }))]} />
          <Pick inline label="Group by" value={by} set={setBy} options={[{ value: 'package', label: 'Work package' }, { value: 'grade', label: 'Grade' }, { value: 'type', label: 'Type' }, { value: 'none', label: 'None' }]} />
        </div>
        <div className="between"><div className="chips" role="group" aria-label="Show">{chips.map(([k, label, is]) => <button key={k} aria-pressed={chip === k} onClick={() => setChip(k)}>{label} <span>{base.filter(is).length}</span></button>)}</div>
          <span className="muted" role="status">{count(rows.length, 'booking')} · {count(groups.length, 'group')}</span></div>
      </div>
      {!locked && chosen.length > 0 && (
        <div className="bulk" role="region" aria-label="Selected bookings"><b>{chosen.length} selected</b>
          <button className="second" disabled={busy} onClick={billAll}>Bill {size}</button><button className="second" onClick={() => setBulk('writeOff')}>Write Off {size}</button><button className="second" onClick={() => setBulk('postpone')}>Postpone {size}</button>
          <button className="link" onClick={() => setTicked([])}>Clear selection</button></div>
      )}
      {lines.length === 0 ? <p className="empty">There is nothing open to bill on this project.</p> : rows.length === 0 && <p className="empty">No bookings match. Change the search or the filters.</p>}
      {groups.map(([name, list]) => {
        const ids = list.map((l) => l.entryId), sum = list.reduce((s, l) => s + hours(l), 0), off = list.reduce((s, l) => s + part(l, l.writeOff), 0);
        const on = ids.filter((i) => ticked.includes(i)).length;
        return (
          <div key={name} className="group">
            <div className="between group-head"><div><h3>{name}</h3><small>{count(list.length, 'booking')}</small></div><span className="right"><b className="blue">{show(total(list, 'bill'))}</b><small>{sum > 0 && h(sum)}{off > 0 && ` · ${h(off)} written off`}</small></span></div>
            <table className="bookings">
              <thead><tr>{!locked && <th className="tickbox"><input type="checkbox" aria-label={`Select all bookings of ${name}`} checked={on === ids.length} ref={(e) => { if (e) e.indeterminate = on > 0 && on < ids.length; }} onChange={(e) => tick(ids, e.target.checked)} /></th>}<th className="date">Date</th><th>Booking</th><th className="right hours">Hours</th><th className="do">Treatment</th><th className="right">Bill Now</th></tr></thead>
              <tbody>
                {list.map((l) => {
                  const k = kindOf(l), split = l.bill > 0 && k !== 'bill';
                  return (
                    <tr key={l.entryId} data-testid={l.entryId}>
                      {!locked && <td className="tickbox"><input type="checkbox" aria-label={`Select booking ${l.entryId}, ${day(l.postingDate)}`} checked={ticked.includes(l.entryId)} onChange={(e) => tick([l.entryId], e.target.checked)} /></td>}
                      <td className="date"><b>{day(l.postingDate)}</b></td>
                      <td className="booking">{l.text}<small>{[l.grade ?? (l.type === 'Milestone' && l.dueOn ? `Milestone, due ${day(l.dueOn)}` : l.type), l.appliedRate !== null && `${show(l.appliedRate)} / h`].filter(Boolean).join(' · ')} <code>{l.entryId}</code></small>
                        {of(l).length > 0 && <span className="chiplets">{of(l).map((f) => { const Icon = level[f.severity][2]; return <span key={f.key} className={`tag round ${level[f.severity][0]}`} title={f.message}><Icon size={12} aria-hidden="true" />{f.rule} · {ruleName(f)}{f.rule === 'L05' && l.ageInDays ? ` · ${l.ageInDays} days` : f.rule === 'L06' && l.timesPostponed ? ` · ${l.timesPostponed}×` : ''}</span>; })}</span>}
                        {l.reason && <small className="reason">“{l.reason}”</small>}</td>
                      <td className="right hours" data-label="Hours">{l.type === 'Time' ? h(l.quantity) : '—'}</td>
                      <td className="do">{locked ? <span className={`dot ${k}`}>{verb[k]}{split && ' in part'}</span>
                        : <button className="treat" aria-label={`Treatment for booking ${l.entryId}, ${day(l.postingDate)}: ${verb[k]}. Open to change`} disabled={busy} onClick={() => setEdit(l)}><span className={`dot ${k}`}>{verb[k]}{split && ' in part'}</span><ChevronDown size={16} aria-hidden="true" /></button>}
                        {l.bill !== l.openAmount && bill.version > 0 && <span className="tag round">Edited by {bill.preparedBy.split(' ')[0]}</span>}</td>
                      <td className="right" data-label="Bill Now"><b>{show(l.bill)}</b>{k !== 'bill' && <small>{l.type === 'Time' ? `${h(part(l, l.bill))} billed` : `of ${show(l.openAmount)}`}</small>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        );
      })}
      {edit && <Treatment line={edit} currency={bill.currency} close={() => setEdit(undefined)} save={(c, note) => save([c], note)} />}
      {bulk && <Bulk lines={chosen} kind={bulk} currency={bill.currency} close={() => setBulk(undefined)} save={async (c, note) => { const ok = await save(c, note); if (ok) setTicked([]); return ok; }} />}
    </section>
  );
}
