import { Sparkle } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { ApiError, get, post, type Me, type Project, type TestUser } from './api';
import { Approvals } from './Approvals';
import { Assistant, type Context } from './Assistant';
import { BillPage } from './BillPage';
import { brand } from './brand';
import { Notifications, Profile } from './Header';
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
  const [projects, setProjects] = useState<Project[]>([]);
  const [find, setFind] = useState<string>();
  const [context, setContext] = useState<Context>({ title: 'Billing queue' });

  const load = useCallback(() => get<Me>('/api/me').then(setMe, (e: ApiError) => (e.status === 401 ? setMe(null) : setProblem(e.message))), []);
  useEffect(() => { void load(); }, [load]);

  // With company sign-in, the person is signed out there too.
  const signOut = () => post<{ next: string | null }>('/auth/sign-out').then(({ next }) => { if (next) location.assign(next); else { go('/'); setAsking(false); setProblem(undefined); setMe(null); } });
  if (problem) return <main><Message kind="error">{problem}</Message><div><button className="second" onClick={signOut}>Sign out</button></div></main>;
  if (me === undefined) return <main><Loading>Loading</Loading></main>;
  if (me === null) return <SignIn done={load} />;

  const bill = /^\/bills\/(\d+)$/.exec(address)?.[1];
  const approvals = !bill && me.isApprover;
  const role = me.isApprover ? 'Finance Business Partner' : me.isSupport ? 'Support' : 'Engagement Manager';
  const queue = !bill && !approvals && !me.isSupport;
  const leave = (to: string) => { setAsking(false); setFind(undefined); go(to); };
  return (
    <div className={`app ${asking ? 'asking' : ''} ${bill && !me.isApprover ? 'review' : ''}`}>
      <header className={bill ? 'top inner' : 'top'}>
        {bill ? <div id="crumbs" className="crumbs" /> : <Brand where={approvals ? 'Write-off approvals' : me.isSupport ? 'Stuck work' : 'Billing workbench'} />}
        {queue && <Notifications person={me.userId} projects={projects} show={(p) => setFind(p.projectName ?? p.projectId)} />}
        <button className="ask" aria-expanded={asking} onClick={() => setAsking(!asking)}><span><Sparkle size={15} fill="currentColor" aria-hidden="true" /></span>Ask {brand.name}</button>
        {!bill && <div className="who"><strong>{me.displayName}</strong><span>{role}</span></div>}
        <Profile me={me} role={role} signOut={signOut} switched={() => { setProjects([]); leave('/'); return load(); }} />
      </header>
      {me.isSupport ? <Support setContext={setContext} /> : bill ? <BillPage key={bill} id={Number(bill)} go={leave} setContext={setContext} approver={me.isApprover} />
        : approvals ? <Approvals go={leave} setContext={setContext} /> : <Queue key={me.userId} go={leave} setContext={setContext} loaded={setProjects} find={find} />}
      {/* A talk belongs to one bill. On another bill it starts again. */}
      {asking && <Assistant key={context.billId ?? 'lists'} context={context} close={() => setAsking(false)} />}
    </div>
  );
}

const Brand = ({ where }: { where: string }) => <div className="brand"><Logo /><span className="line" /><strong>{brand.name.toUpperCase()}</strong><span className="where">{where}</span></div>;

function SignIn({ done }: { done: () => Promise<void> }) {
  const [users, setUsers] = useState<TestUser[] | null>([]);
  const [problem, setProblem] = useState(location.hash === '#failed' ? 'The sign-in did not work. Please try again.' : undefined);
  const [busy, setBusy] = useState(false);
  useEffect(() => { get<{ testUsers: TestUser[] | null }>('/auth/options').then((o) => setUsers(o.testUsers), (e: ApiError) => setProblem(e.message)); }, []);
  const signIn = (signInName: string) => { setBusy(true); post('/auth/sign-in', { signInName }).then(done).catch((e: ApiError) => { setProblem(e.message); setBusy(false); }); };
  return (
    <>
      <header className="top"><Brand where="Billing workbench" /></header>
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
