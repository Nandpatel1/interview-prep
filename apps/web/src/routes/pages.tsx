import { Brain, FileText, History as HistoryIcon, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import { PlaceholderPage } from './Placeholder';

export function Setup() {
  return (
    <PlaceholderPage
      title="New interview"
      description="Pick a type, level and duration."
      icon={<Sparkles size={24} />}
      emptyTitle="Interview setup is on its way"
      emptyText="Choose resume, tech-specific, DSA, LLD, HLD, database, behavioral or mixed — then start talking."
      phase={2}
    />
  );
}

export function History() {
  return (
    <PlaceholderPage
      title="History"
      description="Every interview you've done, with transcripts and reports."
      icon={<HistoryIcon size={24} />}
      emptyTitle="Nothing here yet"
      emptyText="Finished interviews appear here, filterable by type and score."
      phase={5}
    />
  );
}

export function Memory() {
  return (
    <PlaceholderPage
      title="Memory"
      description="What the interviewer remembers about you."
      icon={<Brain size={24} />}
      emptyTitle="No memories yet"
      emptyText="Weak areas, strengths and questions already asked are kept here. You can pin or forget anything."
      phase={6}
    />
  );
}

export function Settings() {
  return (
    <PlaceholderPage
      title="Settings"
      description="Voice, push-to-talk, microphone and interviewer model."
      icon={<SettingsIcon size={24} />}
      emptyTitle="Settings come later"
      emptyText="Defaults are in place: Opus 5.5 at medium effort, 30-minute interviews, ⌥ Space to talk."
      phase={7}
    />
  );
}

export function Report() {
  return (
    <PlaceholderPage
      title="Report"
      description="Score and detailed feedback."
      icon={<FileText size={24} />}
      emptyTitle="Reports are generated after an interview"
      emptyText="You'll see an overall score, per-dimension feedback and what to practise next."
      phase={4}
    />
  );
}
