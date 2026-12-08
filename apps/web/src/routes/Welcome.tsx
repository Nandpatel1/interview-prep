import { useState } from 'react';
import { ArrowRight, AudioLines, Brain, ClipboardCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { api } from '@/lib/api';
import { Button, Kbd } from '@/components/ui';
import { MicCheck, ServicesCheck, SoundCheck } from '@/features/setup/ReadyCheck';

const FEATURES = [
  {
    icon: AudioLines,
    title: 'A spoken interview',
    text: 'Claude interviews you out loud: system design, coding, behavioural or your resume. Answer by voice or by typing.',
  },
  {
    icon: ClipboardCheck,
    title: 'An honest report',
    text: 'A score per skill with evidence from what you said, ideal answers, and what to study next.',
  },
  {
    icon: Brain,
    title: 'It remembers',
    text: 'Weak spots and past questions carry over, so the next interview picks up where you left off.',
  },
];

/**
 * First-run welcome (F7.6): what the app is, then the prerequisites checked live (Claude login,
 * Deepgram key, mic, speakers), each with a fix. Shown until finished or skipped.
 */
export default function Welcome({ onDone }: { onDone: () => void }) {
  const [servicesOk, setServicesOk] = useState(false);
  const [micOk, setMicOk] = useState(false);
  const [busy, setBusy] = useState(false);

  const finish = async () => {
    setBusy(true);
    await api.updateSettings({ onboarded: true }).catch(() => {});
    onDone();
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: 'easeOut' }}
      className="mx-auto flex w-full max-w-2xl flex-col gap-10 px-6 py-16"
    >
      <header>
        <p className="text-sm font-medium text-accent">Welcome</p>
        <h1 className="mt-2 text-[32px] font-semibold tracking-tight">Practise interviews out loud</h1>
        <p className="mt-3 text-[15px] leading-relaxed text-muted">
          A mock interviewer that runs on this computer, with Claude asking the questions and Deepgram
          handling the voice. Your interviews stay here.
        </p>
      </header>

      <ul className="grid gap-4 sm:grid-cols-3">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="rounded-card border border-line bg-panel p-5">
            <Icon size={18} className="text-accent" aria-hidden />
            <p className="mt-3 text-sm font-medium">{title}</p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted">{text}</p>
          </li>
        ))}
      </ul>

      <section aria-labelledby="checks" className="flex flex-col gap-3">
        <h2 id="checks" className="text-[15px] font-semibold tracking-tight">
          Let’s check everything works
        </h2>
        <ServicesCheck onOk={() => setServicesOk(true)} />
        <MicCheck deviceId={null} onOk={() => setMicOk(true)} />
        <SoundCheck onOk={() => {}} />
        <p className="text-[13px] text-muted">
          Stuck? <span className="text-fg">Troubleshooting</span> in the project’s README.md covers each
          problem. In an interview, press <Kbd combo="Alt+Space" className="mx-0.5 align-middle" /> to talk
          (you can change it in Settings).
        </p>
      </section>

      <div className="flex items-center justify-between border-t border-line pt-6">
        <Button variant="ghost" onClick={() => void finish()} disabled={busy}>
          Skip for now
        </Button>
        <Button variant="primary" onClick={() => void finish()} loading={busy}>
          {servicesOk && micOk ? 'Get started' : 'Continue anyway'} <ArrowRight size={16} />
        </Button>
      </div>
    </motion.div>
  );
}
