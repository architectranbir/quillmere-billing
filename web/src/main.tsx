import { FluentProvider, webDarkTheme, webLightTheme } from '@fluentui/react-components';
import { StrictMode, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App';
import './style.css';

const dark = window.matchMedia('(prefers-color-scheme: dark)');

function Root() {
  const isDark = useSyncExternalStore((f) => { dark.addEventListener('change', f); return () => dark.removeEventListener('change', f); }, () => dark.matches);
  return <FluentProvider theme={isDark ? webDarkTheme : webLightTheme}><App /></FluentProvider>;
}

createRoot(document.getElementById('root')!).render(<StrictMode><Root /></StrictMode>);
