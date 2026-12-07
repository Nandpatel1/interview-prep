// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { Kbd } from './Kbd';

afterEach(cleanup);

describe('Kbd', () => {
  it('renders one keycap per key', () => {
    const { container } = render(<Kbd combo="Alt+Space" />);
    const caps = container.querySelectorAll('kbd');
    expect(caps).toHaveLength(2);
    expect(caps[1]?.textContent).toBe('Space');
  });
});
