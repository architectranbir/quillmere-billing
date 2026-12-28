import { ArrowUp, Sparkles, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { post, type Answer, type ApiError } from './api';

export type Context = { title: string; billId?: number; ideas?: string[] };
type Turn = { question: string; answer?: Answer; problem?: string };

const origin: Partial<Record<Answer['kind'], string>> = { Data: 'Straight from the data, without AI', Model: 'Written by AI, numbers checked', HeldBack: 'The AI answer did not pass the check' };

export function Assistant({ context, first, close }: { context: Context; first?: string; close: () => void }) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const asked = useRef<string>(undefined);

  const ask = useCallback(async (question: string) => {
    setBusy(true); setText('');
    setTurns((t) => [...t, { question }]);
    const finish = (part: Partial<Turn>) => setTurns((t) => t.map((x, i) => (i === t.length - 1 ? { ...x, ...part } : x)));
    try { finish({ answer: await post<Answer>('/assistant/ask', { billId: context.billId ?? null, question }) }); }
    catch (e) { finish({ problem: (e as ApiError).message }); }
    finally { setBusy(false); }
  }, [context.billId]);

  useEffect(() => { box.current?.focus(); }, []);
  useEffect(() => { if (first && asked.current !== first) { asked.current = first; void ask(first); } }, [first, ask]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [turns]);

  return (
    <aside className="assistant" aria-label="Quillmere assistant" onKeyDown={(e) => e.key === 'Escape' && close()}>
      <div className="head"><Sparkles size={18} aria-hidden="true" /><div><h2>Quillmere assistant</h2><small>{context.title}</small></div><button className="icon" aria-label="Close assistant" onClick={close}><X size={18} /></button></div>
      <div className="talk" aria-live="polite">
        {turns.length === 0 && <p className="muted">Ask about your bills, a finding or a billing policy. Policies are quoted with their source.</p>}
        {turns.map((t, i) => (
          <div key={i} className="turn">
            <p className="question">{t.question}</p>
            {t.problem ? <p className="bad">{t.problem}</p> : !t.answer ? <p className="loading" role="status"><span className="spin" aria-hidden="true" />Reading the data and the policies</p> : (
              <>
                <p data-testid="answer">{t.answer.answer}</p>
                {t.answer.sources.map((s) => <details key={s.number}><summary>[{s.number}] {s.title}: {s.section}</summary><p>{s.text}</p><small>{s.version} of the policy</small></details>)}
                {origin[t.answer.kind] && <small className="origin">{origin[t.answer.kind]}</small>}
              </>
            )}
          </div>
        ))}
        <div ref={end} />
      </div>
      <div className="foot">
        {turns.length === 0 && <div className="ideas">{context.ideas?.map((q) => <button key={q} disabled={busy} onClick={() => ask(q)}>{q}</button>)}</div>}
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim() && !busy) void ask(text.trim()); }}>
          <input ref={box} aria-label="Question" placeholder="Ask a question" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} />
          <button aria-label="Ask" disabled={busy || !text.trim()}><ArrowUp size={18} /></button>
        </form>
        <small>Quillmere can make mistakes. It never changes amounts, approves or posts. You make every decision.</small>
      </div>
    </aside>
  );
}
