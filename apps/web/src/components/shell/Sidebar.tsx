import { NavLink } from 'react-router';
import {
  Brain,
  Gauge,
  GraduationCap,
  History,
  LayoutDashboard,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  type LucideIcon,
} from 'lucide-react';
import { cn } from '@/lib/cn';
import { Tooltip } from '@/components/ui';
import { ServerStatus } from './ServerStatus';

const NAV: { to: string; label: string; icon: LucideIcon; end?: boolean }[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/learn', label: 'Learn', icon: GraduationCap },
  { to: '/history', label: 'History', icon: History },
  { to: '/usage', label: 'Usage', icon: Gauge },
  { to: '/memory', label: 'Memory', icon: Brain },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function Sidebar({ collapsed, onToggle }: { collapsed: boolean; onToggle: () => void }) {
  const item = (to: string, label: string, Icon: LucideIcon, end?: boolean) => {
    const link = (
      <NavLink
        to={to}
        end={end}
        className={({ isActive }) =>
          cn(
            'flex h-10 items-center gap-3 rounded-control px-3 text-sm font-medium transition-colors duration-150',
            collapsed && 'justify-center px-0',
            isActive ? 'bg-raised text-fg' : 'text-muted hover:bg-raised/60 hover:text-fg',
          )
        }
      >
        <Icon size={18} strokeWidth={1.75} className="shrink-0" />
        {!collapsed && label}
      </NavLink>
    );
    return collapsed ? (
      <Tooltip key={to} content={label} side="right">
        {link}
      </Tooltip>
    ) : (
      <div key={to}>{link}</div>
    );
  };

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-line bg-panel/60 py-5 transition-[width] duration-200 ease-out-soft',
        collapsed ? 'w-[72px] px-3' : 'w-60 px-4',
      )}
    >
      <div className={cn('mb-8 flex items-center', collapsed ? 'justify-center' : 'justify-between px-2')}>
        {!collapsed && (
          <div className="flex items-center gap-2.5">
            <img src="/favicon.svg" alt="" className="size-7" />
            <span className="text-[15px] font-semibold tracking-tight">Interview Prep</span>
          </div>
        )}
        <button
          onClick={onToggle}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="cursor-pointer rounded-md p-1.5 text-muted transition-colors hover:bg-raised hover:text-fg"
        >
          {collapsed ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
        </button>
      </div>

      {collapsed ? (
        <Tooltip content="New interview" side="right">
          <NavLink
            to="/new"
            aria-label="New interview"
            className="mb-6 flex h-10 items-center justify-center rounded-control bg-accent text-accent-ink transition-colors hover:bg-accent-strong"
          >
            <Plus size={18} />
          </NavLink>
        </Tooltip>
      ) : (
        <NavLink
          to="/new"
          className="mb-6 flex h-10 items-center justify-center gap-2 rounded-control bg-accent text-sm font-medium text-accent-ink transition-colors hover:bg-accent-strong"
        >
          <Plus size={16} /> New interview
        </NavLink>
      )}

      <nav className="flex flex-col gap-1">{NAV.map((n) => item(n.to, n.label, n.icon, n.end))}</nav>

      <div className={cn('mt-auto', collapsed && 'flex justify-center')}>
        <ServerStatus compact={collapsed} />
      </div>
    </aside>
  );
}
