import type { MemoryKind } from '@ip/shared';

/** Display order and copy for each kind of memory item (F6.6). */
export const KIND_INFO: Record<MemoryKind, { title: string; description: string; empty: string }> = {
  weakness: {
    title: 'Weak spots',
    description: 'The interviewer comes back to these, naturally, until they score well.',
    empty: 'No weak spots remembered.',
  },
  strength: {
    title: 'Strengths',
    description: 'What you do well, so it isn’t tested again and again.',
    empty: 'No strengths remembered.',
  },
  goal: {
    title: 'Goals',
    description: 'What you’re preparing for.',
    empty: 'No goals remembered.',
  },
  context: {
    title: 'About you',
    description: 'Lasting facts, like the stack you work in.',
    empty: 'Nothing remembered about you.',
  },
  preference: {
    title: 'Preferences',
    description: 'How you like to be interviewed.',
    empty: 'No preferences remembered.',
  },
  topic_covered: {
    title: 'Topics covered',
    description: 'Discussed in depth before.',
    empty: 'No topics remembered.',
  },
  question_asked: {
    title: 'Questions already asked',
    description: 'The interviewer picks different ones.',
    empty: 'No questions remembered.',
  },
};

export const KIND_ORDER: MemoryKind[] = [
  'weakness',
  'strength',
  'goal',
  'context',
  'preference',
  'topic_covered',
  'question_asked',
];
