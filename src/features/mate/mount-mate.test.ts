import { expect, test } from 'vitest';
import { circleDot } from './mount-mate';

test('uses the link look for the resting circle and gives active saves and errors priority', () => {
  expect(circleDot('unknown', null)).toBe('idle');
  expect(circleDot('not-saved', null)).toBe('idle');
  expect(circleDot('no-folder', null)).toBe('saved');
  expect(circleDot('folder', 'archive_success')).toBe('saved');
  expect(circleDot('folder', 'saving')).toBe('saving');
  expect(circleDot('folder', 'error')).toBe('error');
});
