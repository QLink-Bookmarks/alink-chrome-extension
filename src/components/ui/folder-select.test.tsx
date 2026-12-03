import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FolderSelect } from './folder-select';

afterEach(cleanup);

const folders = [
  { id: 'one', name: '업무' },
  { id: 'two', name: '읽을거리' },
];
const props = { folders, value: null, placeholder: '폴더 선택', emptyText: '폴더 없음' };

test('calls onChange once with the selected folder and restores focus', () => {
  const handleChange = vi.fn();
  render(<FolderSelect {...props} onChange={handleChange} />);
  const trigger = screen.getByRole('button');
  fireEvent.click(trigger);
  expect(handleChange).not.toHaveBeenCalled();
  const listbox = screen.getByRole('listbox');
  fireEvent.keyDown(listbox, { key: 'ArrowDown' });
  fireEvent.keyDown(listbox, { key: 'Enter' });
  expect(handleChange).toHaveBeenCalledExactlyOnceWith(folders[1]);
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(document.activeElement).toBe(trigger);
});

test('the disabled trigger neither opens nor emits a folder', () => {
  const handleChange = vi.fn();
  render(<FolderSelect {...props} disabled onChange={handleChange} />);
  const trigger = screen.getByRole('button');
  fireEvent.click(trigger);
  fireEvent.keyDown(trigger, { key: 'ArrowDown' });
  expect(screen.queryByRole('listbox')).toBeNull();
  expect(handleChange).not.toHaveBeenCalled();
});
