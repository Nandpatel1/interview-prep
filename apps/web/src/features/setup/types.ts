import {
  BookUser,
  Boxes,
  Braces,
  Cpu,
  Database,
  MessagesSquare,
  Network,
  Shuffle,
  type LucideIcon,
} from 'lucide-react';
import type { InterviewType, Level } from '@ip/shared';

export const TYPE_INFO: Record<InterviewType, { label: string; description: string; icon: LucideIcon }> = {
  resume: {
    label: 'Resume-based',
    description: 'Deep-dives into your own projects and claims',
    icon: BookUser,
  },
  tech: {
    label: 'Technology-specific',
    description: 'Internals, best practices and debugging in one tech',
    icon: Cpu,
  },
  dsa: {
    label: 'DSA / Problem solving',
    description: 'Algorithms, data structures, complexity',
    icon: Braces,
  },
  lld: {
    label: 'LLD / Machine coding',
    description: 'Class design, patterns, a working code structure',
    icon: Boxes,
  },
  hld: { label: 'HLD / System design', description: 'Architecture, scale, trade-offs', icon: Network },
  database: {
    label: 'Database',
    description: 'SQL, modelling, indexing, transactions, NoSQL',
    icon: Database,
  },
  behavioral: { label: 'Behavioral', description: 'STAR stories, ownership, conflict', icon: MessagesSquare },
  mixed: { label: 'Mixed', description: 'A realistic blend, chosen by the interviewer', icon: Shuffle },
};

export const LEVEL_LABELS: Record<Level, string> = {
  junior: 'Junior',
  mid: 'Mid',
  senior: 'Senior',
  staff: 'Staff',
};

export const TECH_SUGGESTIONS = [
  'Java',
  'Spring Boot',
  'React',
  'Node.js',
  'TypeScript',
  'Go',
  'Python',
  'Kubernetes',
  'AWS',
  'Kafka',
  'Redis',
];

export const DURATIONS = [15, 30, 45, 60] as const;
