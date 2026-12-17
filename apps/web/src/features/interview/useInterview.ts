import { useEffect, useState, useSyncExternalStore } from 'react';
import type { AppSettings } from '@ip/shared';
import { api } from '@/lib/api';
import { useToast } from '@/components/ui';
import { InterviewClient, type InterviewSnapshot } from './client';

const EMPTY: InterviewSnapshot = {
  connection: 'connecting',
  phase: 'idle',
  mic: 'unknown',
  transcript: [],
  partial: '',
  streaming: null,
  recordingSince: null,
  metrics: [],
  interview: null,
  clock: null,
  board: [],
  seeded: null,
  evaluation: { state: 'pending' },
  voiceDown: { tts: false, stt: false },
  plan: null,
  pending: [],
  lessonNotes: null,
  focus: null,
};
const noop = () => () => {};

/** Creates the InterviewClient for this room and exposes its state to React. */
export function useInterview(interviewId: string) {
  const toast = useToast();
  const [settings, setSettings] = useState<AppSettings | null>(null);
  /** The first settings request finished (or failed): the room can start either way. */
  const [ready, setReady] = useState(false);
  const [client, setClient] = useState<InterviewClient | null>(null);

  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    // If the server is down, start with defaults (the socket reconnects by itself) and keep
    // asking, so the push-to-talk key and mic choice apply as soon as it's back (F7.4).
    const load = (delay: number) =>
      api
        .settings()
        .then((s) => alive && (setSettings(s), setReady(true)))
        .catch(() => {
          if (!alive) return;
          setReady(true);
          timer = window.setTimeout(() => load(Math.min(delay * 2, 10_000)), delay);
        });
    void load(1000);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, []);

  const micDeviceId = settings?.micDeviceId ?? null;
  useEffect(() => {
    if (!ready) return;
    // The client owns a socket, mic and audio graph, so it must be created and disposed by an
    // effect (StrictMode-safe); storing it in state is the point.
    const c = new InterviewClient(interviewId, micDeviceId);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setClient(c);
    return () => c.dispose();
    // micDeviceId changes are applied via setMicDevice, not by recreating the client.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [interviewId, ready]);

  useEffect(() => {
    if (!client) return;
    return client.onNotice((n) => toast.show({ tone: n.tone, title: n.title, description: n.description }));
  }, [client, toast]);

  const snap = useSyncExternalStore(client?.subscribe ?? noop, client?.getSnapshot ?? (() => EMPTY));

  const setMicDevice = async (deviceId: string | null) => {
    await client?.setMicDevice(deviceId);
    setSettings(await api.updateSettings({ micDeviceId: deviceId }));
  };

  return { client, snap, settings, setMicDevice };
}
