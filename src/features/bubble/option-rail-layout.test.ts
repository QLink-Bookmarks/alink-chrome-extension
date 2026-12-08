import { describe, expect, it } from 'vitest';
import { calculateBubbleLayout, type BubbleAnchor } from './bubble-layout';
import { calculateOptionRailLayout } from './option-rail-layout';

describe('option rail placement', () => {
  const viewport = { width: 900, height: 660 };

  it.each([
    ['left', 'right'],
    ['right', 'left'],
    ['top', 'left'],
    ['bottom', 'left'],
  ] as const)('places the rail from the %s edge on the %s side of the bubble', (edge, side) => {
    for (const size of [32, 64]) {
      const stageSize = size * 1.5;
      const stage = {
        x: edge === 'left' ? 8 : edge === 'right' ? viewport.width - stageSize - 8 : 420,
        y: edge === 'top' ? 8 : edge === 'bottom' ? viewport.height - stageSize - 8 : 220,
        width: stageSize,
        height: stageSize,
      };
      const body = { ...stage, width: size, height: size };
      const anchor: BubbleAnchor = { edge, viewport, stage, body };
      const bubble = calculateBubbleLayout(anchor, 240);
      const rail = calculateOptionRailLayout(bubble, anchor, 3, true);
      expect(rail).toMatchObject({
        side,
        y: bubble.y,
        x: side === 'left' ? bubble.x - 48 : bubble.x + bubble.width + 8,
      });
      expect(rail.x).toBeGreaterThanOrEqual(8);
      expect(rail.x + 40).toBeLessThanOrEqual(viewport.width - 8);
      expect(rail.y + 114).toBeLessThanOrEqual(viewport.height - 8);
    }
  });

  it('tries the other side for the top and bottom edges', () => {
    const bubble = { x: 8, y: 110, width: 320, height: 240 };
    for (const edge of ['top', 'bottom'] as const) {
      expect(calculateOptionRailLayout(bubble, { edge, viewport }, 3, true)).toMatchObject({
        side: 'right',
        x: 336,
        y: 110,
      });
    }
  });

  it('folds above the bubble or below it if the top is too close to the viewport', () => {
    const anchor = { edge: 'right', viewport: { width: 420, height: 520 } } as const;
    const bubble = { x: 36, y: 200, width: 320, height: 210 };
    expect(calculateOptionRailLayout(bubble, anchor, 3, true)).toMatchObject({
      side: 'top',
      labelSide: 'top',
      x: 36,
      y: 152,
    });
    expect(calculateOptionRailLayout({ ...bubble, y: 12 }, anchor, 3, true)).toMatchObject({
      side: 'bottom',
      labelSide: 'bottom',
      x: 36,
      y: 230,
    });
    expect(calculateOptionRailLayout({ ...bubble, y: 57 }, anchor, 3, true).labelSide).toBe(
      'bottom',
    );
  });

  it('keeps shorter bubbles and their rails within the lower viewport margin', () => {
    const bubble = { x: 240, y: 595, width: 320, height: 55 };
    const anchor = { edge: 'right', viewport } as const;
    expect(calculateOptionRailLayout(bubble, anchor, 2, true).y).toBe(572);
    expect(calculateOptionRailLayout(bubble, anchor, 2, false).y).toBe(578);
  });
});
