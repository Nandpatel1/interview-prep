import { describe, expect, it } from 'vitest';
import { SpeechChunker, stripMarkdown } from './chunker.js';
import { buildKeyterms, extractTechTerms } from './keyterms.js';

/** Feeds text in random-ish small deltas, like a token stream. */
function run(text: string, size = 3): string[] {
  const c = new SpeechChunker();
  const out: string[] = [];
  for (let i = 0; i < text.length; i += size) out.push(...c.push(text.slice(i, i + size)));
  out.push(...c.end());
  return out;
}

describe('SpeechChunker', () => {
  it('cuts at sentence ends and emits before the stream ends', () => {
    const c = new SpeechChunker();
    expect(c.push('That makes sense, thanks for explaining it. ')).toEqual([
      'That makes sense, thanks for explaining it.',
    ]);
    expect(c.push('How would you scale the')).toEqual([]);
    expect(c.end()).toEqual(['How would you scale the']);
  });

  it('lets the first chunk end at a clause so speech starts sooner, but not later ones', () => {
    const c = new SpeechChunker();
    expect(c.push('Okay, so if the Redis cluster goes down completely, ')).toEqual([
      'Okay, so if the Redis cluster goes down completely,',
    ]);
    expect(c.push('the database takes every read, and that hurts. Then what')).toEqual([
      'the database takes every read, and that hurts.',
    ]);
    expect(c.end()).toEqual(['Then what']);
  });

  it('does not cut the first chunk at an early comma', () => {
    expect(run('Ha, sounds like you are stealing my lines! Fine.')).toEqual([
      'Ha, sounds like you are stealing my lines!',
      'Fine.',
    ]);
  });

  it('merges very short fragments with the next sentence', () => {
    expect(run('Okay. Got it. What would you cache first, and why?')).toEqual([
      'Okay. Got it. What would you cache first, and why?',
    ]);
  });

  it('never speaks fenced code, even when fences are split across deltas', () => {
    const text =
      "I've put a sketch on the board, have a look.\n```ts\nconst x = cache.get(key);\nif (!x) load();\n```\nWhat do you think happens on a miss?";
    for (const size of [1, 2, 3, 7]) {
      const out = run(text, size).join(' ');
      expect(out).not.toMatch(/cache\.get|load\(|const|ts/);
      expect(out).toContain("I've put a sketch on the board, have a look.");
      expect(out).toContain('What do you think happens on a miss?');
    }
  });

  it('drops an unclosed fence at the end', () => {
    expect(run('See the board for the full version, please.\n```python\nprint(1)').join(' ')).toBe(
      'See the board for the full version, please.',
    );
  });
});

describe('stripMarkdown', () => {
  it('removes syntax and inline code but keeps the words', () => {
    expect(stripMarkdown('**Great** point, use the `put` method and _then_ check [docs](http://x).')).toBe(
      'Great point, use the method and then check docs.',
    );
    expect(stripMarkdown('## Next step\n- First, define the API')).toBe('Next step First, define the API');
  });
});

describe('keyterms', () => {
  it('extracts technical-looking words', () => {
    expect(
      extractTechTerms(
        'So you would put ElastiCache in front of DynamoDB, using base62 and SQS? Node.js is fine.',
      ),
    ).toEqual(['ElastiCache', 'DynamoDB', 'base62', 'SQS', 'Node.js']);
  });
  it('puts session terms first, dedupes and caps', () => {
    const k = buildKeyterms(['Rust', 'redis'], 'Tell me about ScyllaDB.');
    expect(k.slice(0, 3)).toEqual(['Rust', 'redis', 'ScyllaDB']);
    expect(k.filter((x) => x.toLowerCase() === 'redis')).toHaveLength(1);
    expect(k.length).toBeLessThanOrEqual(50);
  });
});
