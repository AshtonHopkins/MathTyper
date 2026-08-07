import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './ui/styles.css';
import { App } from './ui/App.tsx';

const host = document.getElementById('root');
if (!host) throw new Error('Missing #root element');

createRoot(host).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
