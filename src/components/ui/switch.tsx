import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

interface SwitchProps extends Omit<ComponentProps<'button'>, 'onChange' | 'onClick'> {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function Switch({ checked, onCheckedChange, className, ...props }: SwitchProps) {
  return (
    <button
      {...props}
      type="button"
      role="switch"
      aria-checked={checked}
      className={cn(
        'flex h-6 w-10 shrink-0 cursor-pointer items-center rounded-full border border-muted-foreground bg-muted px-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring aria-checked:border-ring aria-checked:bg-ring',
        className,
      )}
      onClick={() => onCheckedChange(!checked)}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-[18px] shrink-0 rounded-full border border-muted-foreground bg-card transition-transform duration-150 motion-reduce:transition-none',
          checked && 'translate-x-4 border-ring dark:bg-background',
        )}
      />
    </button>
  );
}
