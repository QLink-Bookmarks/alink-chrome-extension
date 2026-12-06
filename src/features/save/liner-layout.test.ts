import { describe, expect, it } from 'vitest';
import { dockedPoint, type MatePosition } from '@/features/mate/position';
import { calculateLinerLayout } from './liner-layout';

const viewport = { width: 800, height: 600 };
const linerSize = { width: 240, height: 24 };

function makeAnchor(edge: MatePosition['edge'], size: 32 | 64, px: number) {
  const scale = size / 32;
  const { x, y } = dockedPoint({ edge, anchor: 'start', px, v: 1 }, viewport, 48 * scale);
  return {
    edge,
    viewport,
    body: { x: x + 2 * scale, y: y + 14 * scale, width: size, height: size },
    head: { x: x + 12 * scale, y: y + 4 * scale, width: 12 * scale, height: 12 * scale },
  };
}

describe.each([32, 64] as const)('%ipx mate', (size) => {
  it.each(['left', 'right', 'bottom'] as const)('uses the space above the %s edge', (edge) => {
    const anchor = makeAnchor(edge, size, 260);
    const { x, y, side } = calculateLinerLayout(anchor, linerSize);
    expect(side).toBe('above');
    expect(y + linerSize.height + 4).toBe(anchor.head.y);
    expect(x).toBe(edge === 'left' ? 8 : edge === 'right' ? 552 : anchor.body.x + (size - 240) / 2);
  });

  it.each(['top', 'left', 'right'] as const)('uses the space below near the %s corner', (edge) => {
    const anchor = makeAnchor(edge, size, 8);
    expect(calculateLinerLayout(anchor, linerSize)).toEqual({
      x: edge === 'right' ? 552 : 8,
      y: anchor.body.y + size + 4,
      side: 'below',
    });
  });
});

it('uses the upper position when it leaves exactly 8px of clearance', () => {
  const anchor = makeAnchor('left', 32, 32);
  expect(calculateLinerLayout(anchor, linerSize)).toEqual({ x: 8, y: 8, side: 'above' });
});
