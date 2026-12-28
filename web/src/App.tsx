import { Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, post, type Me, type TestUser } from './api';
import { Approvals } from './Approvals';
import { Assistant, type Context } from './Assistant';
import { BillPage } from './BillPage';
import { Queue } from './Queue';
import { Support } from './Support';
import { initials, Loading, Logo, Message } from './ui';

function useAddress(): [string, (to: string) => void] {
  const [address, setAddress] = useState(location.pathname);
  useEffect(() => {
    const back = () => setAddress(location.pathname);
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  return [address, useCallback((to: string) => { history.pushState(null, '', to); setAddress(to); scrollTo(0, 0); }, [])];
}

export function App() {
  const [me, setMe] = useState<Me | null>();
  const [problem, setProblem] = useState<string>();
  const [address, go] = useAddress();
  const [asking, setAsking] = useState(false);
  const [first, setFirst] = useState<{ question: string; billId?: number }>();
  const [context, setContext] = useState<Context>({ title: 'Billing queue' });

  const load = useCallback(() => get<Me>('/api/me').then(setMe, (e: ApiError) => (e.status === 401 ? setMe(null) : setProblem(e.message))), []);
  useEffect(() => { void load(); }, [load]);
  const ask = useCallback((question?: string) => { setFirst(question ? { question, billId: context.billId } : undefined); setAsking(true); }, [context.billId]);

  // With company sign-in, the person is signed out there too.
  const signOut = () => post<{ next: string | null }>('/auth/sign-out').then(({ next }) => { if (next) location.assign(next); else { go('/'); setAsking(false); setProblem(undefined); setMe(null); } });
  if (problem) return <main><Message kind="error">{problem}</Message><div><button className="second" onClick={signOut}>Sign out</button></div></main>;
  if (me === undefined) return <main><Loading>Loading</Loading></main>;
  if (me === null) return <SignIn done={load} />;

  const bill = /^\/bills\/(\d+)$/.exec(address)?.[1];
  const approvals = !bill && (address === '/approvals' || (address === '/' && me.isApprover));
  return (
    <div className={asking ? 'app asking' : 'app'}>
      <header className="top">
        <div className="brand"><Logo /><span className="line" /><strong>QUILLMERE</strong><span className="where">{approvals ? 'Approvals' : 'Billing workbench'}</span></div>
        <nav aria-label="Main">
          {me.isSupport ? <button className="link" aria-current="page" onClick={() => go('/')}>Stuck work</button> : me.isApprover
            ? <button className="link" aria-current={approvals ? 'page' : undefined} onClick={() => go('/approvals')}>Approvals</button>
            : <button className="link" aria-current={address === '/' ? 'page' : undefined} onClick={() => go('/')}>Billing queue</button>}
        </nav>
        <button className="ask" aria-expanded={asking} onClick={() => (asking ? setAsking(false) : ask())}><span><Sparkles size={15} aria-hidden="true" /></span>Ask Quillmere</button>
        <div className="who"><strong>{me.displayName}</strong><span>{me.isApprover ? 'Finance approver' : me.isSupport ? 'Support' : 'Engagement manager'}</span></div>
        <span className="avatar" aria-hidden="true">{initials(me.displayName)}</span>
        <button className="link" onClick={signOut}>Sign out</button>
      </header>
      {me.isSupport ? <Support setContext={setContext} /> : bill ? <BillPage key={bill} id={Number(bill)} go={go} ask={ask} setContext={setContext} home={me.isApprover ? ['/approvals', 'Approvals'] : ['/', 'Billing queue']} />
        : approvals ? <Approvals go={go} setContext={setContext} /> : <Queue go={go} setContext={setContext} />}
      {/* A talk belongs to one bill. On another bill it starts again. */}
      {asking && <Assistant key={context.billId ?? 'lists'} context={context} first={first?.billId === context.billId ? first?.question : undefined} close={() => setAsking(false)} />}
    </div>
  );
}

function SignIn({ done }: { done: () => Promise<void> }) {
  const [users, setUsers] = useState<TestUser[] | null>([]);
  const [problem, setProblem] = useState(location.hash === '#failed' ? 'The sign-in did not work. Please try again.' : undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get<{ testUsers: TestUser[] | null }>('/auth/options').then((o) => setUsers(o.testUsers), (e: ApiError) => setProblem(e.message)); }, []);
  const signIn = (signInName: string) => { setBusy(true); post('/auth/sign-in', { signInName }).then(done).catch((e: ApiError) => { setProblem(e.message); setBusy(false); }); };
  return (
    <>
      <header className="top"><div className="brand"><Logo /><span className="line" /><strong>QUILLMERE</strong><span className="where">Billing workbench</span></div></header>
      <main className="signin">
        <h1>Sign in</h1>
        <p className="lead">Prepare, check and approve project bills before they go to SAP.</p>
        {problem && <Message kind="error">{problem}</Message>}
        {users === null ? <div><a className="primary" href="/auth/start">Sign in with your company account</a></div> : <ul className="card people">
          {users.map((u) => (
            <li key={u.signInName}>
              <button disabled={busy} aria-label={`Sign in as ${u.displayName}`} onClick={() => signIn(u.signInName)}>
                <span className="avatar">{initials(u.displayName)}</span>
                <span><strong>{u.displayName}</strong><small>{u.description}</small></span>
              </button>
            </li>
          ))}
        </ul>}
        {users && <p className="muted">This is a development system. All people, customers and amounts are made up.</p>}
      </main>
    </>
  );
}
