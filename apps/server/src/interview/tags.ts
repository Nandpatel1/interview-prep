/**
 * Inline tags the model writes into speech that are never spoken:
 * - `[hint]` (interviews): marks a reply that contains a hint (logged).
 * - `[step N]` (lessons, F8.3): "show frame N of the walkthrough now". The board moves when the
 *   voice reaches that point, so the visual follows the explanation at no extra token cost.
 *
 * Text arrives in streamed deltas, so a tag can be split across two deltas: a tail that may be the
 * start of a tag is held back until the next delta decides it.
 */

const TAG = /\[(hint|step\s{0,2}(\d{1,2}))\]\s*/gi;
/** A possible beginning of a tag ("[", "[st", "[step 1"…). */
const PARTIAL = /^\[(h(i(n(t)?)?)?|s(t(e(p(\s{0,2}\d{0,2})?)?)?)?)?$/i;
const MAX_TAG = 10;

export interface Cue {
  /** Offset into the returned `text` where the cue sits. */
  at: number;
  /** As written: 1-based frame number. */
  step: number;
}

export interface Filtered {
  text: string;
  hold: string;
  hint: boolean;
  cues: Cue[];
}

export function filterTags(hold: string, delta: string): Filtered {
  const s = hold + delta;
  let text = '';
  let last = 0;
  let hint = false;
  const cues: Cue[] = [];
  for (const m of s.matchAll(TAG)) {
    text += s.slice(last, m.index);
    if (m[2] === undefined) hint = true;
    else cues.push({ at: text.length, step: Number(m[2]) });
    last = m.index + m[0].length;
  }
  let rest = s.slice(last);
  let held = '';
  const open = rest.lastIndexOf('[');
  if (open !== -1) {
    const tail = rest.slice(open);
    if (tail.length < MAX_TAG && PARTIAL.test(tail)) {
      held = tail;
      rest = rest.slice(0, open);
    }
  }
  return { text: text + rest, hold: held, hint, cues };
}
