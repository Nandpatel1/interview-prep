/**
 * Phase 3 smoke test against a running server (`npm run dev`): the interviewer's board and the
 * candidate's workspace, end to end with the real interviewer.
 *
 *   npx tsx apps/server/scripts/smoke-workspace.ts [--type lld|dsa|hld]
 *
 * lld: opens the interview (expects seed_workspace), writes a few files over REST, shares (the
 *      interviewer should call read_workspace), edits one file and shares again (the second read
 *      should be a diff only). hld: draws a whiteboard scene and shares it.
 * Prints the timeline, then the read_workspace log lines kept in the transcript. The interview is
 * ended at the end.
 */
import { performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import type { InterviewInfo, ServerMessage } from '@ip/shared';

const args = process.argv.slice(2);
const type = args.includes('--type') ? args[args.indexOf('--type') + 1]! : 'lld';
const port = process.env.PORT ?? '4317';
const base = `http://127.0.0.1:${port}/api`;

const json = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const res = await fetch(`${base}${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
  });
  if (!res.ok) throw new Error(`${init?.method ?? 'GET'} ${path} → ${res.status} ${await res.text()}`);
  return (await res.json()) as T;
};

const iv = await json<InterviewInfo>('/interviews', {
  method: 'POST',
  body: JSON.stringify({
    config: {
      type,
      level: 'mid',
      durationMin: 20,
      focus: type === 'lld' ? 'Parking lot, in Java' : undefined,
    },
  }),
});
console.log(`interview ${iv.id} (${type})`);
const ws_ = `/interviews/${iv.id}/workspace`;
const write = (path: string, content: string) =>
  json(`${ws_}/file`, { method: 'PUT', body: JSON.stringify({ path, content }) });

const t0 = performance.now();
const at = () => `${String(Math.round(performance.now() - t0)).padStart(6)} ms`;
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws?interviewId=${iv.id}`);
let idle: (() => void) | null = null;
const waitIdle = () => new Promise<void>((r) => (idle = r));
let status = iv.status;

ws.on('message', (data, isBinary) => {
  if (isBinary) return;
  const m = JSON.parse(data.toString()) as ServerMessage;
  switch (m.type) {
    case 'state.changed':
      status = m.interview.status;
      console.log(`${at()}  ◆ ${status}`);
      break;
    case 'interviewer.done':
      console.log(`${at()}  ◀ ${m.turn.text}`);
      break;
    case 'interviewer.state':
      if (m.state === 'idle') {
        const r = idle;
        idle = null;
        r?.();
      }
      break;
    case 'board.item':
      console.log(`${at()}  ▣ board: ${m.item.kind} "${m.item.title}" (${m.item.content.length} chars)`);
      break;
    case 'workspace.seeded':
      console.log(`${at()}  ▣ seeded: ${m.paths.join(', ')}`);
      break;
    case 'workspace.shared':
      console.log(`${at()}  ▣ shared (${m.when})`);
      break;
    case 'error':
      console.log(`${at()}  ✖ ${m.code}: ${m.message}`);
      break;
  }
});
await new Promise((r) => ws.once('open', r));

const say = async (text: string) => {
  console.log(`${at()}  ▶ ${text}`);
  ws.send(JSON.stringify({ type: 'text.answer', text }));
  await waitIdle();
};
const share = async () => {
  console.log(`${at()}  ▶ [Share ⌘↵]`);
  ws.send(JSON.stringify({ type: 'workspace.share' }));
  await waitIdle();
};

ws.send(JSON.stringify({ type: 'interview.start' }));
await waitIdle();

if (type === 'lld') {
  const tree = await json<{ files: { path: string; seeded: boolean }[] }>(ws_);
  console.log(
    `${at()}  files: ${tree.files.map((f) => `${f.path}${f.seeded ? ' (seeded)' : ''}`).join(', ') || '(none)'}`,
  );
  await say(
    "Let me keep it small: one entry gate, spots sized for bikes, cars and trucks, and a smaller vehicle can take a bigger spot. I'll write the core classes now.",
  );
  await write(
    'src/Vehicle.java',
    'public enum Vehicle {\n  BIKE(1), CAR(2), TRUCK(3);\n  final int size;\n  Vehicle(int size) { this.size = size; }\n}\n',
  );
  await write(
    'src/Spot.java',
    'public final class Spot {\n  final int id; final int size; Vehicle parked;\n  Spot(int id, int size) { this.id = id; this.size = size; }\n  boolean fits(Vehicle v) { return parked == null && v.size <= size; }\n}\n',
  );
  await write(
    'src/ParkingLot.java',
    'import java.util.*;\n\npublic final class ParkingLot {\n  private final List<Spot> spots;\n  public ParkingLot(List<Spot> spots) { this.spots = spots; }\n\n  public Optional<Spot> park(Vehicle v) {\n    for (Spot s : spots) {\n      if (s.fits(v)) { s.parked = v; return Optional.of(s); }\n    }\n    return Optional.empty();\n  }\n\n  public void leave(Spot s) { s.parked = null; }\n}\n',
  );
  await share();
  await write(
    'src/ParkingLot.java',
    'import java.util.*;\n\npublic final class ParkingLot {\n  private final List<Spot> spots;\n  public ParkingLot(List<Spot> spots) { this.spots = spots; }\n\n  /** Smallest free spot that fits, so trucks are not left without space. */\n  public synchronized Optional<Spot> park(Vehicle v) {\n    Optional<Spot> best = spots.stream().filter(s -> s.fits(v)).min(Comparator.comparingInt(s -> s.size));\n    best.ifPresent(s -> s.parked = v);\n    return best;\n  }\n\n  public synchronized void leave(Spot s) { s.parked = null; }\n}\n',
  );
  await share();
} else if (type === 'dsa') {
  const tree = await json<{ files: { path: string; seeded: boolean }[] }>(ws_);
  console.log(
    `${at()}  files: ${tree.files.map((f) => `${f.path}${f.seeded ? ' (seeded)' : ''}`).join(', ') || '(none)'}`,
  );
  await say("Okay, I've read the problem. I'll start with the straightforward approach and then optimise.");
  await write(
    'solution.py',
    '# first pass: brute force, then improve\ndef solve(*args):\n    raise NotImplementedError\n',
  );
  await share();
} else {
  await say(
    "I'll keep the first version simple: clients hit an API behind a load balancer, writes go to Postgres, reads go through a Redis cache. Let me draw it.",
  );
  const box = (id: string, x: number, y: number, text: string) => [
    { id, type: 'rectangle', x, y, width: 160, height: 70 },
    {
      id: `${id}-t`,
      type: 'text',
      x: x + 20,
      y: y + 25,
      width: 120,
      height: 20,
      text,
      originalText: text,
      containerId: id,
    },
  ];
  const arrow = (
    id: string,
    from: string,
    to: string,
    x: number,
    y: number,
    dx: number,
    dy = 0,
    text?: string,
  ) => [
    {
      id,
      type: 'arrow',
      x,
      y,
      width: dx,
      height: dy,
      points: [
        [0, 0],
        [dx, dy],
      ],
      startBinding: { elementId: from },
      endBinding: { elementId: to },
      startArrowhead: null,
      endArrowhead: 'arrow',
    },
    ...(text
      ? [
          {
            id: `${id}-t`,
            type: 'text',
            x,
            y,
            width: 80,
            height: 20,
            text,
            originalText: text,
            containerId: id,
          },
        ]
      : []),
  ];
  const elements = [
    ...box('c', 0, 0, 'Client'),
    ...box('lb', 260, 0, 'Load balancer'),
    ...box('api', 520, 0, 'API (x3)'),
    ...box('redis', 520, 200, 'Redis cache'),
    ...box('pg', 800, 0, 'Postgres'),
    ...arrow('a1', 'c', 'lb', 160, 35, 100),
    ...arrow('a2', 'lb', 'api', 420, 35, 100),
    ...arrow('a3', 'api', 'pg', 680, 35, 120, 0, 'writes'),
    ...arrow('a4', 'api', 'redis', 600, 70, 0, 130, 'reads'),
    {
      id: 'n',
      type: 'text',
      x: 0,
      y: 320,
      width: 300,
      height: 20,
      text: 'cache-aside, TTL 5 min',
      originalText: 'cache-aside, TTL 5 min',
    },
  ];
  await json(`${ws_}/whiteboard`, { method: 'PUT', body: JSON.stringify({ type: 'excalidraw', elements }) });
  await share();
}

ws.send(JSON.stringify({ type: 'interview.end' }));
await new Promise((r) => setTimeout(r, 1500));
console.log(`${at()}  final status: ${status}`);
ws.close();
