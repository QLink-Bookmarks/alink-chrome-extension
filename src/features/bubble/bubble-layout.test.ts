import { describe, expect, it } from 'vitest';
import { dockedPoint, type MatePosition } from '@/features/mate/position';
import { calculateBubbleLayout, type BubbleAnchor } from './bubble-layout';

function anchor(
  edge: MatePosition['edge'],
  size: 32 | 64,
  px: number,
  viewport = { width: 800, height: 600 },
): BubbleAnchor {
  const scale = size / 32;
  const stageSize = 48 * scale;
  const stage = dockedPoint({ edge, anchor: 'start', px, v: 1 }, viewport, stageSize);
  return {
    edge,
    viewport,
    stage: { ...stage, width: stageSize, height: stageSize },
    body: { x: stage.x + 2 * scale, y: stage.y + 14 * scale, width: size, height: size },
  };
}

const edges = ['left', 'right', 'top', 'bottom'] as const;

describe.each([32, 64] as const)('%ipx mate', (size) => {
  it.each(edges)('places the card 8px from the %s stage and aims the tail at the body', (edge) => {
    const point = anchor(edge, size, 260);
    const { x, y, width, height, tail } = calculateBubbleLayout(point, 102);
    const { stage, body } = point;
    switch (edge) {
      case 'left':
        expect(x).toBe(stage.x + stage.width + 8);
        break;
      case 'right':
        expect(x + width).toBe(stage.x - 8);
        break;
      case 'top':
        expect(y).toBe(stage.y + stage.height + 8);
        break;
      case 'bottom':
        expect(y + height).toBe(stage.y - 8);
        break;
    }
    expect(tail).toBe(edge === 'left' || edge === 'right' ? 51 : 160);
    if (edge === 'left' || edge === 'right') {
      expect(y + tail!).toBe(body.y + body.height / 2);
    } else {
      expect(x + tail!).toBe(body.x + body.width / 2);
    }
  });

  it.each(edges)('clamps a card beside the %s edge at a corner and in a small viewport', (edge) => {
    const point = anchor(edge, size, 8);
    const side = edge === 'left' || edge === 'right';
    const corner = calculateBubbleLayout(point, 102);
    expect(side ? corner.y : corner.x).toBe(side && size === 64 ? 17 : 8);
    expect(corner.tail).toBe(side ? (size === 32 ? 30 : 51) : size === 32 ? null : 36);
    const small = calculateBubbleLayout(anchor(edge, size, 8, { width: 280, height: 140 }), 600);
    expect(small).toMatchObject({ x: 8, y: 8, width: 264, maxHeight: 124, height: 124 });
  });

  it.each(edges)('preserves the original edge when the card grows beside the %s edge', (edge) => {
    const point = anchor(edge, size, 260);
    const before = calculateBubbleLayout(point, 102);
    const after = calculateBubbleLayout(point, 124, before);
    if (edge === 'bottom') {
      expect(after.y + after.height).toBe(before.y + before.height);
    } else {
      expect(after.y).toBe(before.y);
    }
    expect(after.tail).toBe(before.tail);
  });
});

it('clamps growth and hides the tail when its point enters the rounded corner', () => {
  const point = anchor('right', 32, 544);
  const before = calculateBubbleLayout(point, 102);
  const after = calculateBubbleLayout(point, 124, before);
  expect(before).toMatchObject({ y: 490, tail: null });
  expect(after).toMatchObject({ y: 468, tail: null });
});
