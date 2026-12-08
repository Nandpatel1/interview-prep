import type { WorkspaceMode } from './layout';

/** A language the editor knows: Monaco id for editing, Shiki id for the board. */
export interface Lang {
  id: string;
  label: string;
  ext: string;
  monaco: string;
  shiki: string;
}

export const LANGUAGES: Lang[] = [
  { id: 'python', label: 'Python', ext: 'py', monaco: 'python', shiki: 'python' },
  { id: 'java', label: 'Java', ext: 'java', monaco: 'java', shiki: 'java' },
  { id: 'javascript', label: 'JavaScript', ext: 'js', monaco: 'javascript', shiki: 'javascript' },
  { id: 'typescript', label: 'TypeScript', ext: 'ts', monaco: 'typescript', shiki: 'typescript' },
  { id: 'go', label: 'Go', ext: 'go', monaco: 'go', shiki: 'go' },
  { id: 'cpp', label: 'C++', ext: 'cpp', monaco: 'cpp', shiki: 'cpp' },
  { id: 'c', label: 'C', ext: 'c', monaco: 'cpp', shiki: 'c' },
  { id: 'csharp', label: 'C#', ext: 'cs', monaco: 'csharp', shiki: 'csharp' },
  { id: 'kotlin', label: 'Kotlin', ext: 'kt', monaco: 'kotlin', shiki: 'kotlin' },
  { id: 'rust', label: 'Rust', ext: 'rs', monaco: 'rust', shiki: 'rust' },
  { id: 'swift', label: 'Swift', ext: 'swift', monaco: 'swift', shiki: 'swift' },
  { id: 'ruby', label: 'Ruby', ext: 'rb', monaco: 'ruby', shiki: 'ruby' },
  { id: 'php', label: 'PHP', ext: 'php', monaco: 'php', shiki: 'php' },
  { id: 'scala', label: 'Scala', ext: 'scala', monaco: 'scala', shiki: 'scala' },
  { id: 'sql', label: 'SQL', ext: 'sql', monaco: 'sql', shiki: 'sql' },
  { id: 'shell', label: 'Shell', ext: 'sh', monaco: 'shell', shiki: 'bash' },
  { id: 'html', label: 'HTML', ext: 'html', monaco: 'html', shiki: 'html' },
  { id: 'css', label: 'CSS', ext: 'css', monaco: 'css', shiki: 'css' },
  { id: 'json', label: 'JSON', ext: 'json', monaco: 'json', shiki: 'json' },
  { id: 'yaml', label: 'YAML', ext: 'yaml', monaco: 'yaml', shiki: 'yaml' },
  { id: 'markdown', label: 'Markdown', ext: 'md', monaco: 'markdown', shiki: 'markdown' },
  { id: 'plaintext', label: 'Plain text', ext: 'txt', monaco: 'plaintext', shiki: 'text' },
];

const BY_ID = new Map(LANGUAGES.map((l) => [l.id, l]));
const PLAIN = BY_ID.get('plaintext')!;
const EXT_ALIASES: Record<string, string> = {
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  tsx: 'typescript',
  h: 'c',
  hpp: 'cpp',
  cc: 'cpp',
  cxx: 'cpp',
  kts: 'kotlin',
  yml: 'yaml',
  bash: 'shell',
  zsh: 'shell',
  markdown: 'markdown',
};
const BY_EXT = new Map(LANGUAGES.map((l) => [l.ext, l]));

/** Language from a file name ("Lot.java" → Java); plain text when unknown. */
export function langForPath(path: string): Lang {
  const ext = path.includes('.') ? path.split('.').pop()!.toLowerCase() : '';
  const alias = EXT_ALIASES[ext];
  return (alias ? BY_ID.get(alias) : BY_EXT.get(ext)) ?? PLAIN;
}

/** Best match for a free-form name ("Java", "C++", "py", "Spring Boot") or undefined. */
export function findLang(name?: string | null): Lang | undefined {
  if (!name) return undefined;
  const n = name.trim().toLowerCase();
  const direct = LANGUAGES.find(
    (l) => l.id === n || l.label.toLowerCase() === n || l.ext === n || l.shiki === n,
  );
  if (direct) return direct;
  const alias = EXT_ALIASES[n];
  if (alias) return BY_ID.get(alias);
  if (/spring|jvm/.test(n)) return BY_ID.get('java');
  if (/node|react|express|vue|angular/.test(n)) return BY_ID.get('typescript');
  if (/django|flask|fastapi/.test(n)) return BY_ID.get('python');
  if (/golang/.test(n)) return BY_ID.get('go');
  if (/postgres|mysql|sql/.test(n)) return BY_ID.get('sql');
  return undefined;
}

/** The starting file for single-file modes (DSA, SQL, tech …). */
export function defaultFile(mode: WorkspaceMode, tech?: string): string {
  if (mode === 'sql') return 'queries.sql';
  const lang = findLang(tech);
  return `solution.${lang && lang.id !== 'sql' ? lang.ext : 'py'}`;
}

/** Replaces a path's extension: "solution.py" + Java → "solution.java". */
export function withExtension(path: string, lang: Lang): string {
  const slash = path.lastIndexOf('/');
  const dot = path.lastIndexOf('.');
  return `${dot > slash ? path.slice(0, dot) : path}.${lang.ext}`;
}
