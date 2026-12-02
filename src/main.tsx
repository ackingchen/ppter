import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { enablePatches } from 'immer';
import { ThemeProvider } from '@/components/theme-provider';
import { TooltipProvider } from '@/components/ui/tooltip';
import App from './app/App';
import './index.css';

enablePatches();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider delayDuration={250}>
        <App />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>
);
