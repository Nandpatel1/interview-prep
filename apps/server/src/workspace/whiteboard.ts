/**
 * Excalidraw scene → compact text graph for the interviewer (F3.7). Claude never sees the raw JSON
 * or an image, only something like:
 *
 *   Nodes: [Client] [API Gateway] [Shortener Svc] [Redis] [Postgres]
 *   Edges: Client → API Gateway; API Gateway → Shortener Svc "POST /shorten"
 *   Notes: "Base62 IDs, 7 chars"
 */

interface Point {
  x: number;
  y: number;
}

interface El {
  id: string;
  type: string;
  isDeleted?: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  originalText?: string;
  containerId?: string | null;
  name?: string | null;
  points?: [number, number][];
  startBinding?: { elementId: string } | null;
  endBinding?: { elementId: string } | null;
  startArrowhead?: string | null;
  endArrowhead?: string | null;
  frameId?: string | null;
}

const SHAPES = new Set(['rectangle', 'ellipse', 'diamond', 'image', 'frame', 'magicframe']);
const CONNECTORS = new Set(['arrow', 'line']);
/** How far (px) a loose arrow end may be from a shape and still count as attached to it. */
const SNAP = 40;

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const center = (e: El): Point => ({ x: e.x + e.width / 2, y: e.y + e.height / 2 });
const inside = (p: Point, e: El, pad = 0) =>
  p.x >= e.x - pad && p.x <= e.x + e.width + pad && p.y >= e.y - pad && p.y <= e.y + e.height + pad;
const area = (e: El) => Math.abs(e.width * e.height);

function distanceToBox(p: Point, e: El): number {
  const dx = Math.max(e.x - p.x, 0, p.x - (e.x + e.width));
  const dy = Math.max(e.y - p.y, 0, p.y - (e.y + e.height));
  return Math.hypot(dx, dy);
}

export function parseScene(json: string | null): El[] {
  if (!json) return [];
  try {
    const scene = JSON.parse(json) as { elements?: unknown };
    if (!Array.isArray(scene.elements)) return [];
    return (scene.elements as El[]).filter(
      (e) => e && typeof e === 'object' && !e.isDeleted && typeof e.id === 'string',
    );
  } catch {
    return [];
  }
}

/** The text graph, or '' for an empty whiteboard. */
export function whiteboardToText(json: string | null): string {
  const els = parseScene(json);
  if (els.length === 0) return '';
  const byId = new Map(els.map((e) => [e.id, e]));
  const shapes = els.filter((e) => SHAPES.has(e.type) && e.width && e.height);
  const frames = shapes.filter((e) => e.type === 'frame' || e.type === 'magicframe');
  const nodes = shapes.filter((e) => !frames.includes(e));
  const labels = new Map<string, string[]>();
  const add = (id: string, t: string) => labels.set(id, [...(labels.get(id) ?? []), t]);
  const notes: string[] = [];

  // Text: bound to a shape or arrow, sitting inside a shape (smallest wins), or a free note.
  const texts = els.filter((e) => e.type === 'text').sort((a, b) => a.y - b.y || a.x - b.x);
  for (const t of texts) {
    const txt = clean(t.originalText ?? t.text ?? '');
    if (!txt) continue;
    if (t.containerId && byId.has(t.containerId)) {
      add(t.containerId, txt);
      continue;
    }
    const c = center(t);
    const host = nodes.filter((n) => inside(c, n)).sort((a, b) => area(a) - area(b))[0];
    if (host) add(host.id, txt);
    else notes.push(txt);
  }

  // Name every node; unlabeled ones get "<shape> N" so edges can still refer to them.
  const unnamed: Record<string, number> = {};
  const name = new Map<string, string>();
  const ordered = [...nodes].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const n of ordered) {
    let label = (labels.get(n.id) ?? []).join(' / ');
    if (!label) {
      const kind = n.type === 'image' ? 'image' : n.type === 'rectangle' ? 'box' : n.type;
      unnamed[kind] = (unnamed[kind] ?? 0) + 1;
      label = `${kind} ${unnamed[kind]}`;
    }
    name.set(n.id, label);
  }

  const nearest = (p: Point): El | undefined =>
    nodes
      .map((n) => ({ n, d: distanceToBox(p, n) }))
      .filter((x) => x.d <= SNAP)
      .sort((a, b) => a.d - b.d || area(a.n) - area(b.n))[0]?.n;

  const edges: string[] = [];
  for (const a of els.filter((e) => CONNECTORS.has(e.type))) {
    const pts = a.points?.length ? a.points : [[0, 0] as [number, number]];
    const p0 = { x: a.x + pts[0]![0], y: a.y + pts[0]![1] };
    const p1 = { x: a.x + pts.at(-1)![0], y: a.y + pts.at(-1)![1] };
    const from = (a.startBinding && byId.get(a.startBinding.elementId)) || nearest(p0);
    const to = (a.endBinding && byId.get(a.endBinding.elementId)) || nearest(p1);
    const label = (labels.get(a.id) ?? []).join(' ');
    if (!from && !to) {
      // A loose line is decoration, but text written on it is still something the candidate said.
      if (label) notes.push(label);
      continue;
    }
    // Excalidraw arrows have an end head unless it was removed (null).
    const fwd = a.type === 'arrow' && a.endArrowhead !== null;
    const back = a.type === 'arrow' && !!a.startArrowhead;
    let [l, r] = [from ? name.get(from.id) : '?', to ? name.get(to.id) : '?'];
    let op = fwd && back ? '↔' : fwd ? '→' : back ? '←' : '—';
    if (op === '←') [l, r, op] = [r, l, '→'];
    edges.push(`${l} ${op} ${r}${label ? ` "${label}"` : ''}`);
  }
  edges.sort();

  const groups = frames
    .map((f) => {
      const members = ordered.filter((n) => n.frameId === f.id || (n !== f && inside(center(n), f)));
      const title = clean(f.name ?? '') || (labels.get(f.id) ?? []).join(' ') || 'group';
      return members.length ? `${title}: ${members.map((m) => `[${name.get(m.id)}]`).join(' ')}` : '';
    })
    .filter(Boolean);

  const lines: string[] = [];
  if (ordered.length) lines.push(`Nodes: ${ordered.map((n) => `[${name.get(n.id)}]`).join(' ')}`);
  if (edges.length) lines.push(`Edges: ${edges.join('; ')}`);
  if (groups.length) lines.push(`Groups: ${groups.join('; ')}`);
  if (notes.length) lines.push(`Notes: ${notes.map((n) => `"${n}"`).join(' ')}`);
  const freehand = els.filter((e) => e.type === 'freedraw').length;
  if (freehand) lines.push(`(${freehand} freehand stroke${freehand > 1 ? 's' : ''} not shown)`);
  return lines.join('\n');
}
