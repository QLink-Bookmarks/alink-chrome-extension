import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { Button } from './button';

afterEach(cleanup);

test('acts as a button without submitting its form', () => {
  const handleClick = vi.fn();
  const handleSubmit = vi.fn((event) => event.preventDefault());
  render(
    <form onSubmit={handleSubmit}>
      <Button onClick={handleClick}>저장</Button>
    </form>,
  );
  fireEvent.click(screen.getByRole('button', { name: '저장' }));
  expect(handleClick).toHaveBeenCalledOnce();
  expect(handleSubmit).not.toHaveBeenCalled();
});

test('a disabled button does not invoke its action', () => {
  const handleClick = vi.fn();
  render(
    <Button disabled onClick={handleClick}>
      저장
    </Button>,
  );
  fireEvent.click(screen.getByRole('button'));
  expect(handleClick).not.toHaveBeenCalled();
});
