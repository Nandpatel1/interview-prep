import fs from 'node:fs';
import { describe, expect, it } from 'vitest';

// WCAG 2.x relative luminance / contrast ratio.
const lum = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a: string, b: string) => {
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
};

const css = fs.readFileSync(new URL('../styles/index.css', import.meta.url), 'utf8');
const token = (name: string) => {
  const m = css.match(new RegExp(`--color-${name}:\\s*(#[0-9a-fA-F]{6})`));
  if (!m?.[1]) throw new Error(`token ${name} not found`);
  return m[1];
};

describe('design tokens meet WCAG AA', () => {
  for (const bg of ['bg', 'panel', 'raised']) {
    for (const fg of ['fg', 'muted', 'accent', 'success', 'warning', 'danger']) {
      it(`${fg} on ${bg} ≥ 4.5`, () => expect(ratio(token(fg), token(bg))).toBeGreaterThanOrEqual(4.5));
    }
  }
  it('primary button ink on accent ≥ 4.5', () =>
    expect(ratio(token('accent-ink'), token('accent'))).toBeGreaterThanOrEqual(4.5));
});
