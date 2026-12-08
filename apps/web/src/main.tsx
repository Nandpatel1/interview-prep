import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { MotionConfig } from 'motion/react';
import { ToastProvider, TooltipProvider } from '@/components/ui';
import { router } from './router';
import './styles/index.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {/* F7.1: every motion animation follows the OS "reduce motion" setting. */}
    <MotionConfig reducedMotion="user">
      <TooltipProvider>
        <ToastProvider>
          <RouterProvider router={router} />
        </ToastProvider>
      </TooltipProvider>
    </MotionConfig>
  </StrictMode>,
);
