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
import type { Effort, InterviewType, Interviewer, InterviewerModel, Level } from '@ip/shared';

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

/** Who takes the interview (setup screen, Settings default). */
export const MODEL_LABELS: Record<InterviewerModel, string> = {
  'claude-opus-5-5': 'Opus 5.5',
  'claude-sonnet-5-5': 'Sonnet 5.5',
};
export const EFFORT_LABELS: Record<Effort, string> = { low: 'Low', medium: 'Medium', high: 'High' };

export const MODEL_NOTES: Record<InterviewerModel, string> = {
  'claude-opus-5-5':
    'Best follow-up questions and judgement. Uses your Claude plan’s limits fastest; replies start a little later.',
  'claude-sonnet-5-5':
    'Faster replies and about half the plan usage per interview; a little less probing on hard follow-ups.',
};
export const EFFORT_NOTES: Record<Effort, string> = {
  low: 'Quickest turn-around; fine for practice and voice drills.',
  medium: 'Quick enough for conversation, and thinks about what to probe next. The default.',
  high: 'Thinks longest before each reply. Noticeably slower to answer in a voice interview.',
};

/** e.g. "Opus 5.5 · Medium effort". */
export const interviewerLabel = (i: Interviewer) =>
  `${MODEL_LABELS[i.model]} · ${EFFORT_LABELS[i.effort]} effort`;
