import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/shell/AppShell';
import Dashboard from '@/routes/Dashboard';
import DevUi from '@/routes/DevUi';
import InterviewRoom from '@/routes/InterviewRoom';
import NotFound from '@/routes/NotFound';
import Setup from '@/routes/Setup';
import Report from '@/routes/Report';
import { History, Memory, Settings } from '@/routes/pages';

export const router = createBrowserRouter([
  // Focus mode: no sidebar.
  { path: '/interview/:id', element: <InterviewRoom /> },
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'new', element: <Setup /> },
      { path: 'report/:id', element: <Report /> },
      { path: 'history', element: <History /> },
      { path: 'memory', element: <Memory /> },
      { path: 'settings', element: <Settings /> },
      { path: 'dev/ui', element: <DevUi /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
