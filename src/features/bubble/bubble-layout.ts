import type { MatePosition } from '@/features/mate/position';

interface Size {
  width: number;
  height: number;
}

interface Rect extends Size {
  x: number;
  y: number;
}

export interface BubbleAnchor {
  edge: MatePosition['edge'];
  viewport: Size;
  stage: Rect;
  body: Rect;
}

const margin = 8;
const gap = 8;
const tailInset = 22;

export function calculateBubbleLayout(
  { edge, viewport, stage, body }: BubbleAnchor,
  contentHeight: number,
  previous?: { y: number; height: number },
) {
  const width = Math.min(320, viewport.width - margin * 2);
  const maxHeight = Math.min(480, viewport.height - margin * 2);
  const height = Math.min(maxHeight, contentHeight);
  const bodyX = body.x + body.width / 2;
  const bodyY = body.y + body.height / 2;
  const side = edge === 'left' || edge === 'right';
  let x = bodyX - width / 2;
  let y = bodyY - height / 2;
  switch (edge) {
    case 'left':
      x = stage.x + stage.width + gap;
      break;
    case 'right':
      x = stage.x - gap - width;
      break;
    case 'top':
      y = stage.y + stage.height + gap;
      break;
    case 'bottom':
      y = stage.y - gap - height;
      break;
  }
  if (previous) y = edge === 'bottom' ? previous.y + previous.height - height : previous.y;
  x = Math.max(margin, Math.min(x, viewport.width - width - margin));
  y = Math.max(margin, Math.min(y, viewport.height - height - margin));
  const offset = side ? bodyY - y : bodyX - x;
  const length = side ? height : width;
  return {
    x,
    y,
    width,
    height,
    maxHeight,
    tail: offset >= tailInset && offset <= length - tailInset ? offset : null,
  };
}
