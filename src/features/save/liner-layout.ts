import type { BubbleAnchor } from '@/features/bubble/bubble-layout';

type LinerAnchor = Pick<BubbleAnchor, 'edge' | 'viewport' | 'body'> & {
  head: BubbleAnchor['body'];
};

const margin = 8;
const gap = 4;

export function calculateLinerLayout(
  { edge, viewport, body, head }: LinerAnchor,
  { width, height }: { width: number; height: number },
) {
  const centered = body.x + (body.width - width) / 2;
  const x = Math.max(margin, Math.min(centered, viewport.width - width - margin));
  const above = head.y - gap - height;
  const side = edge === 'top' || above < margin ? 'below' : 'above';
  const y = side === 'above' ? above : body.y + body.height + gap;
  return { x, y, side };
}
