import type { OneShot } from '../claude/oneshot.js';
import type { TurnUsage } from '../claude/conversation.js';

/**
 * Interactive demos (F8.3) are written by a separate one-shot call, never by the teacher: the
 * HTML (thousands of tokens) stays out of the lesson's context, and the teacher keeps talking
 * while it is built. Sonnet is fast and strong at small self-contained front-end code.
 */
export const DEMO_MODEL = 'claude-sonnet-5-5';
export const DEMO_TIMEOUT_MS = 150_000;
const MAX_HTML = 120_000;

export const DEMO_SYSTEM = `You build one small interactive teaching widget: a single self-contained HTML document shown
in an iframe on a learning board, beside a voice lesson. A learner plays with it to build intuition.

Hard rules:
- Output only the HTML document, starting with <!doctype html>. No explanation, no markdown fences.
- Everything inline: one <style>, one <script>. No external files, fonts, images, CDNs, fetch, storage,
  alert/prompt/confirm, or submitting forms (the frame blocks all of these).
- Under ~250 lines of plain JavaScript (no frameworks). Draw with DOM elements, SVG or canvas.
- Dark theme: page #0e1117, panels #181c25, borders #2e3447, text #e7eaf0, muted #8a93a6, accent #7c9cff,
  success #3ecf8e, warning #f5b84a, danger #ff6b6b. Font: Inter, system-ui, sans-serif; code ui-monospace.
  14px base, generous spacing, 10px radius. Transparent-feeling, calm, uncluttered.
- Fluid width (360–900px); height fits the content. Never 100vh or fixed full-screen layouts.
- Interactive: clear labelled controls (buttons, sliders, inputs, step / play / reset). After every action a
  one-line caption says in plain words what just happened and why. An interesting state is visible before
  any interaction. Animations 200–400 ms; "play" auto-steps at a readable pace (~1 step per second).
- Correct: behaviour matches the real concept precisely (the real algorithm, real numbers, real edge cases).
- Accessible: real <button>s, visible focus, good contrast.`;

/** The HTML document out of the model's answer (fences and chatter removed); null if there is none. */
export function extractHtml(text: string): string | null {
  let t = text.trim();
  const fence = /```(?:html)?\s*\n([\s\S]*?)```/i.exec(t);
  if (fence) t = fence[1]!.trim();
  const start = t.search(/<!doctype html|<html[\s>]/i);
  if (start > 0) t = t.slice(start);
  const end = t.toLowerCase().lastIndexOf('</html>');
  if (end !== -1) t = t.slice(0, end + '</html>'.length);
  if (!/<(html|body|div|svg|canvas|button)[\s>]/i.test(t)) return null;
  if (t.length > MAX_HTML) return null;
  return t;
}

export async function buildDemo(
  oneShot: OneShot,
  req: { title: string; spec: string; topic: string },
): Promise<{ html: string; usage: TurnUsage }> {
  const { text, usage } = await oneShot({
    system: DEMO_SYSTEM,
    prompt: `Lesson topic: ${req.topic}\nWidget title: ${req.title}\n\nWhat it shows and how the learner interacts:\n${req.spec}`,
    model: DEMO_MODEL,
    effort: 'medium',
    timeoutMs: DEMO_TIMEOUT_MS,
  });
  const html = extractHtml(text);
  if (!html) throw new Error('the demo came back without usable HTML');
  return { html, usage };
}
