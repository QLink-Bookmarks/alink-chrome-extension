import { describe, expect, it } from 'vitest';
import { toAriaKeyShortcut } from './app';

describe('toAriaKeyShortcut', () => {
  it.each(['⌥⇧F', 'Alt+Shift+F'])('converts the Chrome shortcut %s to ARIA syntax', (shortcut) => {
    expect(toAriaKeyShortcut(shortcut)).toBe('Alt+Shift+F');
  });

  it.each([undefined, '', '⌥⇧', 'Alt+Unknown', 'Alt+Alt+F', 'F+Shift'])(
    'omits the ARIA shortcut for %s',
    (shortcut) => {
      expect(toAriaKeyShortcut(shortcut)).toBeUndefined();
    },
  );
});
