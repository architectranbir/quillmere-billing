import { AlertCircle, ArrowRight, Bell, Check, LogOut, Undo2, X } from 'lucide-react';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { get, money, post, when, type Me, type Project, type TestUser } from './api';
import { initials } from './ui';

/** A panel under a button in the header. Escape or a click outside closes it. */
function Panel({ label, button, className, children }: { label: string; button: ReactNode; className: string; children: (close: () => void) => ReactNode }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); box.current?.querySelector('button')?.focus(); };
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    addEventListener('pointerdown', away);
    return () => removeEventListener('pointerdown', away);
  }, [open]);
  return (
    <div ref={box} className="panel-box" onKeyDown={(e) => { if (e.key === 'Escape' && open) close(); }}>
      <button className={className} aria-label={label} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>{button}</button>
      {open && <div className="panel" role="dialog" aria-label={label.split(',')[0]}>{children(close)}</div>}
    </div>
  );
}

export function Profile({ me, role, signOut, switched }: { me: Me; role: string; signOut: () => void; switched: () => Promise<void> }) {
  // Test users exist only on a development system. With company sign-in there is nobody to switch to.
  const [users, setUsers] = useState<TestUser[]>([]);
  useEffect(() => { get<{ testUsers: TestUser[] | null }>('/auth/options').then((o) => setUsers(o.testUsers ?? []), () => undefined); }, []);
  const face = <span className={`avatar ${me.isApprover ? 'teal' : ''}`} aria-hidden="true">{initials(me.displayName)}</span>;
  return (
    <Panel label={`Profile, ${me.displayName}`} className="face" button={face}>
      {(close) => (
        <>
          <div className="row me">{face}<div><strong>{me.displayName}</strong><small>{role}</small></div></div>
          {users.length > 0 && <div className="switch-to"><small>Switch profile</small>{users.map((u) => (
            <button key={u.signInName} disabled={u.displayName === me.displayName} onClick={() => { close(); void post('/auth/sign-in', { signInName: u.signInName }).then(switched); }}><span className="avatar small" aria-hidden="true">{initials(u.displayName)}</span><span>{u.displayName}<small>{u.description}</small></span>{u.displayName === me.displayName && <Check size={18} aria-label="Signed in" />}</button>
          ))}</div>}
          <div className="right"><button className="link dark" onClick={signOut}><LogOut size={16} aria-hidden="true" />Sign Out</button></div>
        </>
      )}
    </Panel>
  );
}

const news: Record<string, [string, ReactNode, string]> = {
  Returned: ['Finance rejected the write-off', <Undo2 size={17} />, 'amber'], Rejected: ['Finance closed the bill', <X size={17} />, 'red'],
  Refused: ['SAP refused the bill', <AlertCircle size={17} />, 'red'], Approved: ['Finance approved the write-off', <Check size={17} />, 'green'], Posted: ['The bill was posted to SAP', <Check size={17} />, 'green'],
};
const about = (p: Project) => (p.billStatus && p.changedAt && news[p.billStatus] && (p.billStatus !== 'Approved' || p.decided) ? news[p.billStatus] : undefined);
const keyOf = (p: Project) => `${p.billId}:${p.billStatus}:${p.changedAt}`;

/** What happened to the bills of this person. It is read from the bills. Only "read" is kept, in this browser. */
export function Notifications({ person, projects, show }: { person: number; projects: Project[]; show: (p: Project) => void }) {
  const store = `read-notifications-${person}`;
  const [read, setRead] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(store) ?? '[]') as string[]; } catch { return []; } });
  const [unreadOnly, setUnreadOnly] = useState(false);
  const mark = (keys: string[], on: boolean) => { const next = on ? [...new Set([...read, ...keys])].slice(-200) : read.filter((k) => !keys.includes(k)); setRead(next); try { localStorage.setItem(store, JSON.stringify(next)); } catch { /* private window */ } };
  const all = projects.filter(about).sort((a, b) => b.changedAt!.localeCompare(a.changedAt!));
  const fresh = all.filter((p) => !read.includes(keyOf(p)));
  const list = unreadOnly ? fresh : all;
  const today = new Date().toDateString();
  return (
    <Panel label={`Notifications, ${fresh.length} unread`} className="bell" button={<><Bell size={20} aria-hidden="true" />{fresh.length > 0 && <b>{fresh.length}</b>}</>}>
      {(close) => (
        <>
          <div className="between"><h2>Notifications</h2><span className="row"><button className="link" disabled={!fresh.length} onClick={() => mark(fresh.map(keyOf), true)}>Mark All as Read</button><button className="icon" aria-label="Close" onClick={close}><X size={18} /></button></span></div>
          <div className="tabs wide-tabs" role="group" aria-label="Show"><button aria-pressed={!unreadOnly} onClick={() => setUnreadOnly(false)}>All <span>{all.length}</span></button><button aria-pressed={unreadOnly} onClick={() => setUnreadOnly(true)}>Unread <span>{fresh.length}</span></button></div>
          {list.length === 0 && <p className="empty">{unreadOnly ? 'Everything is read.' : 'No notifications yet.'}</p>}
          <ul>{list.map((p, i) => {
            const [title, icon, tone] = about(p)!, key = keyOf(p), isNew = !read.includes(key);
            const group = (x: Project) => (new Date(x.changedAt!).toDateString() === today ? 'Today' : 'Earlier');
            return (
              <li key={key} className={isNew ? 'new' : undefined}>{(i === 0 || group(list[i - 1]!) !== group(p)) && <small className="when">{group(p)}</small>}
                <div className="news"><span className={`bubble ${tone}`} aria-hidden="true">{icon}</span><div><div className="between"><strong>{title}</strong><small>{group(p) === 'Today' ? when(p.changedAt!).slice(-5) : when(p.changedAt!).slice(0, 10)}</small></div>
                  <p>{p.customerName} · {p.projectName}</p>{(p.writeOffAmount ?? 0) > 0 && <small>Write-off {money(p.writeOffAmount!, p.currency)}</small>}{p.decisionComment && <blockquote>“{p.decisionComment}”</blockquote>}
                  <div className="row"><button className="link" onClick={() => { mark([key], true); show(p); close(); }}>Show in Queue <ArrowRight size={15} aria-hidden="true" /></button><button className="link quiet-link" onClick={() => mark([key], isNew)}>{isNew ? 'Mark as Read' : 'Mark as Unread'}</button></div></div></div></li>
            );
          })}</ul>
        </>
      )}
    </Panel>
  );
}
