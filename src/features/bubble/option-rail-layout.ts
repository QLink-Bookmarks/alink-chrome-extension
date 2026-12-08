import type { BubbleAnchor } from './bubble-layout';

const margin = 8;
const gap = 8;
const thickness = 40;
const tagGap = 4;
const tagHeight = 24;

type Side = BubbleAnchor['edge'];

export function calculateOptionRailLayout(
  bubble: { x: number; y: number; width: number; height: number },
  { edge, viewport }: Pick<BubbleAnchor, 'edge' | 'viewport'>,
  buttonCount: number,
  hasHideSite: boolean,
) {
  const length = 10 + buttonCount * 30 + (buttonCount - 1) * 4 + (hasHideSite ? 6 : 0);
  const left = bubble.x - gap - thickness;
  const right = bubble.x + bubble.width + gap;
  const fitsLeft = left >= margin;
  const fitsRight = right + thickness <= viewport.width - margin;
  const preferred = edge === 'left' ? 'right' : 'left';
  const side: Side = edge === 'right' || (preferred === 'left' && fitsLeft) ? 'left' : 'right';
  if (length <= viewport.height - margin * 2 && (side === 'left' ? fitsLeft : fitsRight)) {
    const x = side === 'left' ? left : right;
    const y = Math.min(bubble.y, viewport.height - margin - length);
    const labelRoom = side === 'left' ? x : viewport.width - x - thickness;
    return { x, y, side, labelSide: side, labelRoom: labelRoom - margin - tagGap };
  }

  const above = bubble.y - gap - thickness;
  const below = bubble.y + bubble.height + gap;
  const horizontalSide: Side = above >= margin ? 'top' : 'bottom';
  const y =
    horizontalSide === 'top' ? above : Math.min(below, viewport.height - margin - thickness);
  const aligned = preferred === 'left' ? bubble.x : bubble.x + bubble.width - length;
  const x = Math.max(margin, Math.min(aligned, viewport.width - margin - length));
  const labelRoom = horizontalSide === 'top' ? y : viewport.height - y - thickness;
  const labelSide =
    labelRoom >= margin + tagGap + tagHeight
      ? horizontalSide
      : horizontalSide === 'top'
        ? 'bottom'
        : 'top';
  return { x, y, side: horizontalSide, labelSide, labelRoom: Infinity };
}
