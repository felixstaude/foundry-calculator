import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import { initGroups } from './sync/group';
import { App } from './ui/App';

initGroups();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
