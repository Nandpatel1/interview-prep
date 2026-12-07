/**
 * Keyterms for Nova-3 (F1.3): domain words that STT would otherwise mishear.
 * Built per recording from a stable base list + technical words the interviewer used recently.
 */
export const BASE_KEYTERMS = [
  'Redis',
  'Kafka',
  'PostgreSQL',
  'MySQL',
  'MongoDB',
  'DynamoDB',
  'Cassandra',
  'Elasticsearch',
  'Kubernetes',
  'Docker',
  'GraphQL',
  'gRPC',
  'REST',
  'WebSocket',
  'idempotency',
  'idempotent',
  'sharding',
  'LRU',
  'TTL',
  'CDN',
  'OAuth',
  'JWT',
  'microservices',
  'Node.js',
  'TypeScript',
  'JavaScript',
  'NoSQL',
  'ACID',
  'base62',
  'hashmap',
  'mutex',
  'semaphore',
  'deadlock',
  'Big O',
];

const MAX_KEYTERMS = 50;

/** Words that look technical: inner capitals, acronyms, digits, dots (Node.js), camelCase. */
const TECHNICAL = /^(?:[A-Z][a-z]+[A-Z]\w*|[a-z]+[A-Z]\w*|[A-Z]{2,}[a-z]?s?|\w*\d\w*|[A-Za-z]+\.[a-z]{2,})$/;

export function extractTechTerms(text: string): string[] {
  const words = text.match(/[A-Za-z0-9][A-Za-z0-9.+#-]*[A-Za-z0-9+#]/g) ?? [];
  return words.filter((w) => w.length >= 3 && TECHNICAL.test(w));
}

export function buildKeyterms(extra: string[] = [], recentInterviewerText = ''): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  // Session-specific terms first so they survive the cap.
  for (const t of [...extra, ...extractTechTerms(recentInterviewerText), ...BASE_KEYTERMS]) {
    const k = t.trim();
    if (!k || seen.has(k.toLowerCase())) continue;
    seen.add(k.toLowerCase());
    out.push(k);
    if (out.length >= MAX_KEYTERMS) break;
  }
  return out;
}
