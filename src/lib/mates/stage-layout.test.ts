import { expect, test } from 'vitest';
import overlay from '../../../public/mates/icons/overlay_manifest.json';
import { readStageLayouts } from './stage-layout';

test('centers both rays above the body using package geometry', () => {
  const layout = readStageLayouts(overlay);
  expect(layout[32].rects.hoverRays).toEqual([12, 7, 12, 12]);
  expect(layout[64].rects.hoverRays).toEqual([24, 14, 24, 24]);
  const moved = structuredClone(overlay);
  moved.geometry['32'].rects.body[0]! += 4;
  moved.geometry['32'].rects.body[1]! += 2;
  expect(readStageLayouts(moved)[32].rects.hoverRays).toEqual([16, 9, 12, 12]);
});
