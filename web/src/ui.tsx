import { AlertCircle, Check, CheckCircle2, ChevronDown, Info, Sparkle, X } from 'lucide-react';
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { brand } from './brand';

/** Our own mark: a quill that ends in a line of ink. */
export function Logo() {
  if (brand.logo) return <img className="logo wide-logo" src={brand.logo} alt="" />;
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
  Approved: ['info', 'On its way to SAP'],
  Refused: ['error', 'Refused by SAP'],
  Posted: ['success', 'Posted to SAP'],
};
export function Status({ value, text }: { value: string; text?: string }) {
  const [tone, label] = look[value] ?? ['neutral', value];
  return <span className={`tag ${tone}`} data-testid="status">{text ?? label}</span>;
}

export function Dialog({ title, sub, close, foot, children }: { title: string; sub?: ReactNode; close: () => void; foot?: ReactNode; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} onClose={close} aria-label={title}>
      <div className="between dialog-head"><div><h2>{title}</h2>{sub && <p className="muted">{sub}</p>}</div><button className="icon" aria-label="Close" onClick={() => box.current?.close()}><X size={18} /></button></div>
      <div className="dialog-body">{children}</div>
      {foot && <div className="dialog-foot">{foot}</div>}
    </dialog>
  );
}

export type Option = { value: string; label: string; count?: number };
type PickProps = { label: string; value: string; options: Option[]; set: (value: string) => void; inline?: boolean; className?: string };

/** A list box with counts. `inline` shows the label inside the button. */
export function Pick({ label, value, options, set, inline, className }: PickProps) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const now = options.find((o) => o.value === value) ?? options[0]!;
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  const show = () => { setAt(Math.max(0, options.indexOf(now))); setOpen(true); };
  const choose = (o: Option) => { set(o.value); setOpen(false); };
  const key = (e: KeyboardEvent) => {
    if (!open) { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); show(); } return; }
    if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } else if (e.key === 'Tab') setOpen(false);
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(options[at]!); }
    else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(e.key)) {
      e.preventDefault();
      setAt(e.key === 'Home' ? 0 : e.key === 'End' ? options.length - 1 : Math.min(options.length - 1, Math.max(0, at + (e.key === 'ArrowDown' ? 1 : -1))));
    }
  };
  return (
    <div ref={box} className={`pick ${inline ? 'inline' : ''} ${className ?? ''}`}>
      {!inline && <span className="over" id={`${id}-l`}>{label}</span>}
      <button type="button" role="combobox" aria-label={`${label}: ${now.label}`} aria-expanded={open} aria-controls={`${id}-o`} aria-haspopup="listbox" aria-activedescendant={open ? `${id}-${at}` : undefined} onClick={() => (open ? setOpen(false) : show())} onKeyDown={key}>
        {inline && <span className="muted">{label}</span>}<span className="now">{now.label}</span><ChevronDown size={16} aria-hidden="true" />
      </button>
      {open && (
        <ul role="listbox" id={`${id}-o`} aria-label={label}>
          {options.map((o, i) => (
            <li key={o.value} id={`${id}-${i}`} role="option" aria-selected={o === now} className={i === at ? 'at' : undefined} onPointerMove={() => setAt(i)} onClick={() => choose(o)}>
              <span className="tick">{o === now && <Check size={16} aria-hidden="true" />}</span>{o.label}{o.count !== undefined && <span className="count">{o.count}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const AiTag = () => <span className="ai-tag"><Sparkle size={11} fill="currentColor" aria-hidden="true" />AI</span>;

export type Note = { text: string; kind?: 'ok' | 'info' };
export function Toast({ note, close }: { note: Note; close: () => void }) {
  useEffect(() => { const t = setTimeout(close, 8000); return () => clearTimeout(t); }, [note, close]);
  return <div className="toast" role="status">{note.kind === 'info' ? <Info size={18} aria-hidden="true" /> : <CheckCircle2 size={18} aria-hidden="true" />}<span>{note.text}</span><button aria-label="Dismiss notification" onClick={close}><X size={16} /></button></div>;
}

/** A panel on the right side, such as the audit log. */
export function Drawer({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { box.current?.showModal(); }, []);
  return (
    <dialog ref={box} className="drawer" onClose={close} aria-label={title} onClick={(e) => { if (e.target === box.current) box.current?.close(); }}>
      <div className="between"><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => box.current?.close()}><X size={18} /></button></div>
      <div className="drawer-body">{children}</div>
    </dialog>
  );
}

export type Item = { label: string; sub?: string; icon?: ReactNode; run: () => void };
/** A button with a short list of actions. */
export function Menu({ label, title, items }: { label: string; title: string; items: Item[] }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  const shut = () => { setOpen(false); box.current?.querySelector('button')?.focus(); };
  const key = (e: KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') shut();
    if (e.key === 'Tab') setOpen(false);
    const all = [...(box.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? [])], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); all[(i + (e.key === 'ArrowDown' ? 1 : all.length - 1)) % all.length]?.focus(); }
  };
  return (
    <div ref={box} className="menu" onKeyDown={key}>
      <button className="second" aria-label={title} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen(!open)}>{label}<ChevronDown size={16} aria-hidden="true" /></button>
      {open && <div role="menu" aria-label={label}>{items.map((i) => <button key={i.label + i.sub} role="menuitem" tabIndex={-1} onClick={() => { shut(); i.run(); }}>{i.icon}<span>{i.label}{i.sub && <small>{i.sub}</small>}</span></button>)}</div>}
    </div>
  );
}
