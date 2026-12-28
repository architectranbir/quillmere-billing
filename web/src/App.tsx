import { Button, MessageBar, MessageBarBody, Spinner } from '@fluentui/react-components';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ApiError, get, post, type Me, type TestUser } from './api';
import { Approvals } from './Approvals';
import { BillPage } from './BillPage';
import { Projects } from './Projects';

export function useAddress(): [string, (to: string) => void] {
  const [address, setAddress] = useState(location.pathname);
  useEffect(() => {
    const back = () => setAddress(location.pathname);
    addEventListener('popstate', back);
    return () => removeEventListener('popstate', back);
  }, []);
  return [address, useCallback((to: string) => { history.pushState(null, '', to); setAddress(to); scrollTo(0, 0); }, [])];
}

export function Problem({ children }: { children: ReactNode }) {
  return <MessageBar intent="error" layout="multiline" role="alert"><MessageBarBody>{children}</MessageBarBody></MessageBar>;
}

export function App() {
  const [me, setMe] = useState<Me | null>();
  const [problem, setProblem] = useState<string>();
  const [address, go] = useAddress();

  const load = useCallback(() => get<Me>('/api/me').then(setMe, (e: ApiError) => (e.status === 401 ? setMe(null) : setProblem(e.message))), []);
  useEffect(() => { void load(); }, [load]);

  if (problem) return <main><Problem>{problem}</Problem></main>;
  if (me === undefined) return <main><Spinner label="Loading" /></main>;
  if (me === null) return <SignIn done={load} />;

  const bill = /^\/bills\/(\d+)$/.exec(address)?.[1];
  return (
    <>
      <header className="top">
        <strong>Quillmere Billing</strong>
        <nav className="row" aria-label="Main">
          <Button appearance="subtle" onClick={() => go('/')} aria-current={address === '/' ? 'page' : undefined}>My projects</Button>
          {me.isApprover && <Button appearance="subtle" onClick={() => go('/approvals')} aria-current={address === '/approvals' ? 'page' : undefined}>Approvals</Button>}
        </nav>
        <span className="space" />
        <span>{me.displayName}</span>
        <Button size="small" onClick={() => post('/auth/sign-out').then(() => { go('/'); setMe(null); })}>Sign out</Button>
      </header>
      {bill ? <BillPage key={bill} id={Number(bill)} go={go} /> : address === '/approvals' ? <Approvals go={go} /> : <Projects go={go} />}
    </>
  );
}

function SignIn({ done }: { done: () => Promise<void> }) {
  const [users, setUsers] = useState<TestUser[]>([]);
  const [problem, setProblem] = useState<string>();
  useEffect(() => { get<TestUser[]>('/auth/users').then(setUsers, (e: ApiError) => setProblem(e.message)); }, []);
  return (
    <main className="narrow">
      <h1>Quillmere Billing</h1>
      <p className="muted">This is a development system with made-up data. Choose a test user.</p>
      {problem && <Problem>{problem}</Problem>}
      <ul className="list">
        {users.map((u) => (
          <li key={u.signInName} className="row between">
            <span><strong>{u.displayName}</strong><br /><span className="muted">{u.description}</span></span>
            <Button appearance="primary" aria-label={`Sign in as ${u.displayName}`}
              onClick={() => post('/auth/sign-in', { signInName: u.signInName }).then(done, (e: ApiError) => setProblem(e.message))}>Sign in</Button>
          </li>
        ))}
      </ul>
    </main>
  );
}
