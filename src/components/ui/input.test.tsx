import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, expect, test } from 'vitest';
import { Input } from './input';

afterEach(cleanup);

test('preserves controlled composition edits and exposes the invalid state', () => {
  function ControlledInput() {
    const [value, setValue] = useState('');
    return (
      <Input value={value} onChange={(event) => setValue(event.currentTarget.value)} aria-invalid />
    );
  }
  render(<ControlledInput />);
  const input = screen.getByRole<HTMLInputElement>('textbox');
  fireEvent.compositionStart(input);
  fireEvent.change(input, { target: { value: 'ㅎ' } });
  fireEvent.change(input, { target: { value: '하' } });
  fireEvent.compositionEnd(input, { data: '한' });
  fireEvent.change(input, { target: { value: '한글' } });
  expect(input.value).toBe('한글');
  expect(input.getAttribute('aria-invalid')).toBe('true');
});
