import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@/styles/index.css';
import { isTypingTarget } from '@/components/ui/dom';
import { App } from './App';

// Right-click belongs to the game (card menus, auto-answers), never the browser's own menu with Inspect etc.
// Text fields keep it so copy/paste still works in chat and forms. Game menus open regardless: they listen
// for the same event and are not affected by this default being prevented.
window.addEventListener('contextmenu', (event) => {
  if (!isTypingTarget(event.target)) event.preventDefault();
});

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
