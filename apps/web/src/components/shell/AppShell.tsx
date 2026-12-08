import { useEffect, useState } from 'react';
import { Outlet, useLocation } from 'react-router';
import { motion } from 'motion/react';
import { api } from '@/lib/api';
import Welcome from '@/routes/Welcome';
import { Sidebar } from './Sidebar';

const KEY = 'ip.sidebarCollapsed';

/** Navigation frame. The interview room renders outside it (focus mode). */
export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(KEY) === '1');
  useEffect(() => localStorage.setItem(KEY, collapsed ? '1' : '0'), [collapsed]);
  const { pathname } = useLocation();
  // First run (F7.6): the welcome screen until it's finished or skipped. If the server can't be
  // reached, show the app (its offline banner explains that) rather than a blank page.
  const [onboarded, setOnboarded] = useState<boolean | null>(null);
  useEffect(() => {
    void api
      .settings()
      .then((s) => setOnboarded(s.onboarded))
      .catch(() => setOnboarded(true));
  }, []);

  if (onboarded === false)
    return (
      <main className="h-full overflow-y-auto">
        <Welcome onDone={() => setOnboarded(true)} />
      </main>
    );

  return (
    <div className="flex h-full">
      <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((c) => !c)} />
      <main className="min-w-0 flex-1 overflow-y-auto">
        {/* Page transition (F7.1): a short rise-and-fade per route. */}
        <motion.div
          key={pathname}
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.2, ease: 'easeOut' }}
          className="mx-auto w-full max-w-[1120px] px-10 py-12"
        >
          <Outlet />
        </motion.div>
      </main>
    </div>
  );
}

export function PageHeader({
  title,
  description,
  action,
}: {
  title: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <header className="mb-10 flex items-end justify-between gap-6">
      <div>
        <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
        {description && <p className="mt-2 text-[15px] text-muted">{description}</p>}
      </div>
      {action}
    </header>
  );
}
