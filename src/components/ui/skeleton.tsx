import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

export function Skeleton({ className, ...props }: ComponentProps<'span'>) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'block animate-pulse rounded-full bg-muted motion-reduce:animate-none',
        className,
      )}
      {...props}
    />
  );
}
