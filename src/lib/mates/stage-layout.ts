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
    return { stageSize, rects: { ...rects, hoverRays } };
  }

  return { 32: layout(32), 64: layout(64) };
}
