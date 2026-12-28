import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { Finding } from './api';

/** Our own mark: a quill that ends in a line of ink. */
export function Logo() {
  return (
    <svg className="logo" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M27 4C15 5 8 12 7 23l3-1C20 21 26 14 27 4Z" fill="currentColor" />
      <path d="M22 9 5 28" stroke="var(--page)" strokeWidth="1.6" />
      <path d="M5 28h15" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
    </svg>
  );
}

export const initials = (name: string) => name.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase();

export function Message({ kind, children }: { kind: 'error' | 'warning' | 'success' | 'info'; children: ReactNode }) {
  const Icon = kind === 'success' ? CheckCircle2 : kind === 'info' ? Info : AlertCircle;
  return <div className={`message ${kind}`} role={kind === 'error' ? 'alert' : kind === 'success' ? 'status' : undefined}><Icon size={18} aria-hidden="true" /><div>{children}</div></div>;
}

export const Loading = ({ children }: { children: ReactNode }) => <p className="loading" role="status"><span className="spin" aria-hidden="true" />{children}</p>;

const look: Record<string, [string, string]> = {
  Draft: ['neutral', 'Draft'],
  Submitted: ['warning', 'Waiting for approval'],
  Returned: ['error', 'Returned for change'],
  Rejected: ['error', 'Rejected'],
  Approved: ['info', 'Approved, posting to SAP'],
  Refused: ['error', 'Refused by SAP'],
  Posted: ['success', 'Posted to SAP'],
};
export function Status({ value, text }: { value: string; text?: string }) {
  const [tone, label] = look[value] ?? ['neutral', value];
  return <span className={`tag ${tone}`} data-testid="status">{text ?? label}</span>;
}

/** Counts findings as small tags: what stops the bill first. */
export function Findings({ items }: { items: Finding[] }) {
  const n = (s: Finding['severity']) => items.filter((f) => f.severity === s).length;
  const [block, confirm, advice] = [n('Block'), n('Confirm'), n('Advice')];
  if (!items.length) return <span className="none">None</span>;
  return (
    <span className="dots">
      {block > 0 && <span className="dot error"><b>{block}</b> to fix</span>}
      {confirm > 0 && <span className="dot warning"><b>{confirm}</b> to confirm</span>}
      {advice > 0 && <span className="dot neutral"><b>{advice}</b> to know</span>}
    </span>
  );
}

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} onClose={close} aria-label={title}>
      <div className="between"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => box.current?.close()}><X size={18} /></button></div>
      {children}
    </dialog>
  );
}
