import { createBrowserRouter } from 'react-router';
import { AppShell } from '@/components/shell/AppShell';
import Dashboard from '@/routes/Dashboard';
import DevUi from '@/routes/DevUi';
import InterviewRoom from '@/routes/InterviewRoom';
import NotFound from '@/routes/NotFound';
import Setup from '@/routes/Setup';
import Report from '@/routes/Report';
import History from '@/routes/History';
import Progress from '@/routes/Progress';
import Usage from '@/routes/Usage';
import Settings from '@/routes/Settings';
import Memory from '@/routes/Memory';
import Learn from '@/routes/Learn';
import LessonRoom from '@/routes/LessonRoom';

export const router = createBrowserRouter([
  // Focus mode: no sidebar.
  { path: '/interview/:id', element: <InterviewRoom /> },
  { path: '/lesson/:id', element: <LessonRoom /> },
  {
    element: <AppShell />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: 'new', element: <Setup /> },
      { path: 'report/:id', element: <Report /> },
      { path: 'progress/:type', element: <Progress /> },
      { path: 'learn', element: <Learn /> },
      { path: 'history', element: <History /> },
      { path: 'usage', element: <Usage /> },
      { path: 'memory', element: <Memory /> },
      { path: 'settings', element: <Settings /> },
      { path: 'dev/ui', element: <DevUi /> },
      { path: '*', element: <NotFound /> },
    ],
  },
]);
