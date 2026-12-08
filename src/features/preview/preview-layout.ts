import type { BubbleAnchor } from '@/features/bubble/bubble-layout';

type PreviewAnchor = Pick<BubbleAnchor, 'viewport' | 'body'> & { head: BubbleAnchor['body'] };

export function previewMaxHeight({ viewport, body, head }: PreviewAnchor) {
  return Math.max(0, head.y - 4 - 8, viewport.height - (body.y + body.height) - 4 - 8);
}

export function fitPreviewList(list: HTMLElement, budget: number) {
  list.style.maxHeight = `${Math.max(0, budget)}px`;
  const rows = Array.from(list.children) as HTMLElement[];
  let height = list.scrollHeight;
  if (height > budget && rows.length > 1) {
    const row = rows.findLast((item) => item.offsetTop + 14 <= budget);
    height = Math.max(rows[1]!.offsetTop, row?.offsetTop ?? 0) + 14;
  }
  list.style.maxHeight = `${height}px`;
}
