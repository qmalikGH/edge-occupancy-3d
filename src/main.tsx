import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { Analytics } from '@vercel/analytics/react';
import { App } from './App';
import './styles.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
    {/* Vercel Web Analytics: cookie-free page-view counts, only on Vercel with Analytics enabled (README › Put it online). */}
    <Analytics />
  </StrictMode>,
);
