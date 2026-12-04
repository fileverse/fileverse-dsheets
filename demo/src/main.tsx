import './perf-render';
import { StrictMode } from 'react';
import ReactDOM from 'react-dom/client';
import App from './App.tsx';
import { ThemeProvider } from '@fileverse/ui';

const strict = new URLSearchParams(window.location.search).get('strict') === '1';
const app = (
  <ThemeProvider>
    <App />
  </ThemeProvider>
);

ReactDOM.createRoot(document.getElementById('root')!).render(
  strict ? <StrictMode>{app}</StrictMode> : app,
);
