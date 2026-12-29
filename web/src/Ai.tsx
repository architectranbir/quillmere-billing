import { Sparkle } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';
import { post, type Answer } from './api';
import { brand } from './brand';
import { AiTag } from './ui';

/**
 * The summary comes with the bill and is written by code: amounts, what blocks the bill and whether Finance has to approve.
 * The assistant may add a note without numbers. It is asked for again when the summary or the points change, and it is never stored. Without it the summary stands on its own.
 */
export function AiCard({ title, billId, summary, points, aboutWriteOff = false, children }: { title: string; billId: number; summary: string; points: string; aboutWriteOff?: boolean; children?: ReactNode }) {
  const [note, setNote] = useState<Answer | 'busy'>();
  const [why, setWhy] = useState(false);
  useEffect(() => {
    let left = false;
    setNote(points ? 'busy' : undefined);
    if (!points) return;
    // A short wait, so a page that is left at once or a bill that still changes costs no model call.
    const wait = setTimeout(() => void post<Answer>('/assistant/note', { billId, aboutWriteOff }).then((a) => { if (!left) setNote(a); }, () => { if (!left) setNote(undefined); }), 400);
    return () => { left = true; clearTimeout(wait); };
  }, [billId, aboutWriteOff, points]);
  const text = note !== undefined && note !== 'busy' && note.kind === 'Model' ? note : undefined;
  return (
    <section className="card part ai-card" aria-label={title}>
      <div className="between"><h3><Sparkle size={13} fill="currentColor" aria-hidden="true" />{title}</h3><small>Amounts straight from the data</small></div>
      <p className="says" data-testid="summary">{summary}</p>
      {note === 'busy' && <p className="loading" role="status"><span className="spin" aria-hidden="true" />{brand.name} is reading the {aboutWriteOff ? 'reasons' : 'open points'}</p>}
      {text && (
        <div className="ai-note">
          <button className="plain" aria-expanded={why} aria-label="AI explained" onClick={() => setWhy(!why)}><AiTag /></button>
          <p data-testid="ai-text">{text.answer}</p>
          {why && <p className="explained">{brand.name} wrote this note from {aboutWriteOff ? 'the reasons and the billing policies' : 'the open points of the bill'}. A note with an amount or a decision is not shown. It can be wrong, and it does not decide.</p>}
          {text.sources.map((s) => <details key={s.number}><summary>[{s.number}] {s.title}: {s.section}</summary><p>{s.text}</p><small>{s.version} of the policy</small></details>)}
        </div>
      )}
      {children}
    </section>
  );
}
