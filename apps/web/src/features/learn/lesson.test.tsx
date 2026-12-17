// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { QuizContent, WalkthroughFrame } from '@ip/shared';
import { frameDoc } from '@/features/workspace/board/Demo';
import { withHighlight } from '@/features/workspace/board/Mermaid';
import { Quiz } from '@/features/workspace/board/Quiz';
import { Walkthrough } from '@/features/workspace/board/Walkthrough';
import { ReviewDialog } from './ReviewDialog';

afterEach(cleanup);

describe('demo sandbox document (F8.3)', () => {
  const CSP = `http-equiv="Content-Security-Policy" content="default-src 'none';`;

  it('puts the CSP first in <head>, before any of the demo’s own scripts', () => {
    const doc = frameDoc('<!doctype html><html><head><script>fetch("x")</script></head><body><p>hi</p></body></html>', 'k');
    const head = doc.indexOf('<head>');
    expect(doc.indexOf(CSP)).toBeGreaterThan(head);
    expect(doc.indexOf(CSP)).toBeLessThan(doc.indexOf('fetch("x")'));
    // The size reporter goes at the end of the body, once.
    expect(doc.match(/demoKey/g)).toHaveLength(1);
    expect(doc.indexOf('demoKey')).toBeLessThan(doc.lastIndexOf('</body>'));
  });

  it('is not fooled by <header>, and wraps fragments and head-less documents', () => {
    const withHeader = frameDoc('<html><body><header>Top</header></body></html>', 'k');
    expect(withHeader.indexOf(CSP)).toBeLessThan(withHeader.indexOf('<header>'));
    expect(withHeader).toMatch(/^<html><head><meta/);
    const fragment = frameDoc('<div><button>Go</button></div>', 'k');
    expect(fragment.startsWith('<!doctype html><html><head><meta charset="utf-8">')).toBe(true);
    expect(fragment).toContain(CSP);
  });
});

describe('diagram highlight (F8.3)', () => {
  const flow = 'flowchart LR\n  A[Client] --> B[Cache]\n  B --> C[(DB)]';

  it('styles nodes that exist in a flowchart', () => {
    const out = withHighlight(flow, ['B', 'C']);
    expect(out).toContain('classDef lessonHl');
    expect(out.trimEnd().endsWith('class B,C lessonHl')).toBe(true);
  });

  it('never invents nodes or touches diagrams it can’t style', () => {
    expect(withHighlight(flow, ['Z'])).toBe(flow);
    expect(withHighlight(flow, ['B; click B call evil()'])).toBe(flow);
    const seq = 'sequenceDiagram\n  A->>B: hi';
    expect(withHighlight(seq, ['A'])).toBe(seq);
    expect(withHighlight(flow)).toBe(flow);
  });
});

describe('Quiz', () => {
  const quiz: QuizContent = {
    question: 'A node leaves the ring. Which keys move?',
    options: ['All of them', 'Only the keys it owned'],
    answer: 1,
    explain: 'Only its keys move, to the next node clockwise.',
  };

  it('answers once, marks right and wrong, and explains', () => {
    const onAnswer = vi.fn();
    render(<Quiz quiz={quiz} onAnswer={onAnswer} />);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: /All of them/ }));
    expect(onAnswer).toHaveBeenCalledWith(0);
    expect(screen.getByRole('status').textContent).toMatch(/^Not quite\. Only its keys move/);
    fireEvent.click(screen.getByRole('radio', { name: /Only the keys/ }));
    expect(onAnswer).toHaveBeenCalledTimes(1);
    for (const r of screen.getAllByRole('radio')) expect((r as HTMLButtonElement).disabled).toBe(true);
  });

  it('shows a saved answer, and is read-only without a handler', () => {
    render(<Quiz quiz={{ ...quiz, picked: 1 }} />);
    expect(screen.getByRole('status').textContent).toMatch(/^Yes!/);
  });
});

describe('Walkthrough', () => {
  const frames: WalkthroughFrame[] = [
    { caption: 'One server holds everything', kind: 'text', content: 'Server **A**' },
    { caption: 'Add a second', kind: 'text', content: 'Servers A and B' },
  ];
  function Harness() {
    const [step, setStep] = useState(0);
    return <Walkthrough frames={frames} step={step} onStep={setStep} />;
  }

  it('steps through frames with the buttons and the arrow keys', () => {
    render(<Harness />);
    expect(screen.getByText('1 / 2')).toBeTruthy();
    expect(screen.getByText('One server holds everything')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /next/i }));
    expect(screen.getByText('2 / 2')).toBeTruthy();
    expect(screen.getByText('Add a second')).toBeTruthy();
    fireEvent.keyDown(screen.getByText('2 / 2').closest('[tabindex]')!, { key: 'ArrowLeft' });
    expect(screen.getByText('1 / 2')).toBeTruthy();
  });
});

describe('ReviewDialog', () => {
  it('flip, rate, and "again" cards come back in the same session', () => {
    const cards = [
      { id: 'c1', lessonId: 'l', front: 'Why virtual nodes?', back: 'Even load.', box: 1, dueAt: '' },
      { id: 'c2', lessonId: 'l', front: 'What moves?', back: 'Only its keys.', box: 1, dueAt: '' },
    ];
    render(<ReviewDialog open onOpenChange={() => {}} cards={cards} mode="practice" />);
    expect(screen.getByText('1 / 2')).toBeTruthy();
    const gotIt = () => screen.getByRole('button', { name: /Got it/ }) as HTMLButtonElement;
    expect(gotIt().disabled).toBe(true); // flip first
    fireEvent.click(screen.getByText('Why virtual nodes?'));
    expect(screen.getByText('Even load.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Again/ }));
    expect(screen.getByText('What moves?')).toBeTruthy();
    fireEvent.click(screen.getByText('What moves?'));
    fireEvent.click(gotIt());
    expect(screen.getByText('Why virtual nodes?')).toBeTruthy(); // back again
    fireEvent.click(screen.getByText('Why virtual nodes?'));
    fireEvent.click(gotIt());
    expect(screen.getByText('All done')).toBeTruthy();
    expect(screen.getByText(/2 got it · 1 to look at again/)).toBeTruthy();
  });
});
