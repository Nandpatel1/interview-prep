/**
 * Turns streamed interviewer text into speakable chunks (F1.5).
 *
 * - Cuts at sentence ends (`.?!` + whitespace) and line breaks.
 * - Merges very short fragments ("Okay.") into the next sentence, so TTS gets natural phrases.
 * - Never speaks code: fenced blocks are dropped entirely, inline `code` is removed,
 *   markdown syntax is stripped.
 */
const FENCE = '```';
const MIN_CHARS = 24;
/**
 * The first chunk of a reply may end at a clause boundary (comma, semicolon, colon, dash) once it
 * is this long, so the voice starts ~200–400 ms sooner instead of waiting for a whole sentence.
 */
const FIRST_CLAUSE_MIN_CHARS = 30;

export class SpeechChunker {
  private raw = ''; // unprocessed input (may end in a partial fence)
  private speech = ''; // spoken-candidate text outside fences
  private pending = ''; // cleaned text too short to send yet
  private inFence = false;
  private emitted = 0;

  /** Feed a text delta; returns chunks ready to synthesise. */
  push(delta: string): string[] {
    this.raw += delta;
    this.consumeRaw(false);
    return this.drainSentences(false);
  }

  /** End of the reply: returns whatever is left. */
  end(): string[] {
    this.consumeRaw(true);
    const out = this.drainSentences(true);
    const rest = this.pending.trim();
    this.pending = '';
    if (rest) {
      out.push(rest);
      this.emitted++;
    }
    return out;
  }

  private consumeRaw(final: boolean) {
    for (;;) {
      const i = this.raw.indexOf(FENCE);
      if (i === -1) break;
      if (!this.inFence) this.speech += this.raw.slice(0, i) + '\n';
      this.inFence = !this.inFence;
      this.raw = this.raw.slice(i + FENCE.length);
    }
    // Hold back a trailing run of backticks: it may be the start of a fence.
    const keep = final ? 0 : (this.raw.match(/`{1,2}$/)?.[0].length ?? 0);
    const usable = this.raw.slice(0, this.raw.length - keep);
    if (!this.inFence) this.speech += usable;
    this.raw = this.raw.slice(this.raw.length - keep);
  }

  private drainSentences(final: boolean): string[] {
    const out: string[] = [];
    if (this.emitted === 0 && !this.pending) this.cutFirstClause(out);
    const boundary = /[.!?]+["')\]]*\s+|\n+/g;
    let start = 0;
    let m: RegExpExecArray | null;
    while ((m = boundary.exec(this.speech))) {
      const end = m.index + m[0].length;
      this.emit(this.speech.slice(start, end), out);
      start = end;
    }
    this.speech = this.speech.slice(start);
    if (final && this.speech) {
      this.emit(this.speech, out);
      this.speech = '';
    }
    return out;
  }

  private cutFirstClause(out: string[]) {
    const sentenceEnd = this.speech.search(/[.!?]+["')\]]*\s+|\n+/);
    const clause = /[,;:]\s+|\s[—–-]\s+/g;
    let m: RegExpExecArray | null;
    while ((m = clause.exec(this.speech))) {
      if (sentenceEnd !== -1 && m.index >= sentenceEnd) return;
      if (m.index < FIRST_CLAUSE_MIN_CHARS) continue;
      const end = m.index + m[0].length;
      this.emit(this.speech.slice(0, end), out);
      this.speech = this.speech.slice(end);
      return;
    }
  }

  private emit(piece: string, out: string[]) {
    const clean = stripMarkdown(piece);
    if (!clean) return;
    this.pending = this.pending ? `${this.pending} ${clean}` : clean;
    if (this.pending.length >= MIN_CHARS) {
      out.push(this.pending);
      this.emitted++;
      this.pending = '';
    }
  }
}

/** Removes markdown syntax and inline code so only natural speech remains. */
export function stripMarkdown(text: string): string {
  return text
    .replace(/`[^`]*`/g, ' ') // inline code is never spoken
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ') // images
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1') // links → text
    .replace(/^\s{0,3}#{1,6}\s+/gm, '') // headings
    .replace(/^\s{0,3}>\s?/gm, '') // quotes
    .replace(/^\s*(?:[-*+]|\d+[.)])\s+/gm, '') // list markers
    .replace(/^\s*\|.*\|\s*$/gm, ' ') // table rows
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2') // bold / strike
    .replace(/(^|[\s(])[*_]([^*_\n]+)[*_](?=[\s).,!?:;]|$)/g, '$1$2') // italics
    .replace(/[*_#`|]/g, ' ') // stray syntax
    .replace(/\s+/g, ' ')
    .trim();
}
