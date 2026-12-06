import { expect, test } from 'vitest';
import overlay from '../../../public/mates/icons/overlay_manifest.json';
import { readStageLayouts } from './stage-layout';

test('centers rays above the body and lifts head badges at both sizes', () => {
  const layout = readStageLayouts(overlay);
  expect(layout[32].rects.hoverRays).toEqual([12, 7, 12, 12]);
  expect(layout[64].rects.hoverRays).toEqual([24, 14, 24, 24]);
  expect(layout[32].rects.headBadge).toEqual([12, 4, 12, 12]);
  expect(layout[64].rects.headBadge).toEqual([24, 8, 24, 24]);
  const moved = structuredClone(overlay);
  moved.geometry['32'].rects.body[0]! += 4;
  moved.geometry['32'].rects.body[1]! += 2;
  expect(readStageLayouts(moved)[32].rects.hoverRays).toEqual([16, 9, 12, 12]);
  expect(readStageLayouts(moved)[32].rects.headBadge).toEqual([16, 6, 12, 12]);
});
