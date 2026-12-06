import type { MateSize } from './manifest';
import { readOverlayGeometry } from './overlays';

export function readStageLayouts(manifest: unknown) {
  const geometry = readOverlayGeometry(manifest);

  function layout(size: MateSize) {
    const { stageSize, rects } = geometry[size];
    const [left, top, bodyWidth] = rects.body;
    const [, , width, height] = rects.effect;
    const hoverRays: typeof rects.body = [
      left + (bodyWidth - width) / 2,
      top - size / 32 - height / 2,
      width,
      height,
    ];
    const headBadge: typeof rects.body = [
      hoverRays[0],
      hoverRays[1] - (3 * size) / 32,
      width,
      height,
    ];
    return { stageSize, rects: { ...rects, hoverRays, headBadge } };
  }

  return { 32: layout(32), 64: layout(64) };
}
