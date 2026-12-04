import { expect, test } from 'vitest';
import { closestPosition, dockedPoint, reachedDragThreshold, readMatePosition } from './position';

test('starts dragging at six pixels in any direction', () => {
  expect(reachedDragThreshold({ x: 5.9, y: 0 })).toBe(false);
  expect(reachedDragThreshold({ x: -6, y: 0 })).toBe(true);
  expect(reachedDragThreshold({ x: 4, y: -5 })).toBe(true);
});

test('prefers a side rail when distances are equal', () => {
  const area = { width: 400, height: 400 };
  expect(closestPosition({ x: 10, y: 10 }, area, 48).edge).toBe('left');
  expect(closestPosition({ x: 342, y: 342 }, area, 48).edge).toBe('right');
});

test('defaults when stored coordinates are malformed and clamps valid positions without losing them', () => {
  const invalid = [
    undefined,
    { edge: 'right', anchor: 'end', px: 7, v: 1 },
    { edge: 'left', anchor: 'start', px: Infinity, v: 1 },
    { edge: 'bottom', anchor: 'end', px: 48, v: 0 },
  ];
  for (const value of invalid) {
    const position = readMatePosition(value);
    expect(dockedPoint(position, { width: 400, height: 250 }, 48)).toEqual({ x: 344, y: 74 });
  }
  const position = readMatePosition({ edge: 'left', anchor: 'end', px: 200, v: 1 });
  expect(dockedPoint(position, { width: 400, height: 100 }, 48)).toEqual({ x: 8, y: 8 });
  expect(dockedPoint(position, { width: 400, height: 400 }, 48)).toEqual({ x: 8, y: 152 });
});
