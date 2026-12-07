import { describe, expect, it } from 'vitest';
import { fitPreviewList, previewMaxHeight } from './preview-layout';

describe('previewMaxHeight', () => {
  const viewport = { width: 800, height: 300 };
  const body = { x: 100, y: 250, width: 32, height: 32 };
  const head = { x: 100, y: 235, width: 32, height: 16 };

  it('reserves the gap and viewport margin above a bottom mate', () => {
    expect(previewMaxHeight({ viewport, body, head })).toBe(223);
  });

  it('uses the room below a top mate and clamps a negative result', () => {
    const top = { viewport, body: { ...body, y: 18 }, head: { ...head, y: 4 } };
    expect(previewMaxHeight(top)).toBe(238);
    expect(previewMaxHeight({ ...top, viewport: { ...viewport, height: 45 } })).toBe(0);
  });
});

describe('fitPreviewList', () => {
  it.each([
    [200, '178px'],
    [160, '154px'],
    [100, '92px'],
    [30, '52px'],
  ])('fits mixed row heights in a budget of %s', (budget, height) => {
    const list = document.createElement('div');
    Object.defineProperty(list, 'scrollHeight', { value: 178 });
    for (const top of [0, 38, 78, 102, 140]) {
      const row = document.createElement('div');
      Object.defineProperty(row, 'offsetTop', { value: top });
      list.append(row);
    }
    fitPreviewList(list, budget);
    expect(list.style.maxHeight).toBe(height);
  });
});
