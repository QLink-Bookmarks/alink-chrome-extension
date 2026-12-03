import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

const inputVariants = cva(
  'flex w-full min-w-0 rounded-md border border-input bg-card text-foreground shadow-sm shadow-black/5 outline-none placeholder:text-muted-foreground/50 focus:border-ring focus:ring-[3px] focus:ring-primary/15 disabled:opacity-50 aria-invalid:border-destructive aria-invalid:focus:ring-destructive/30 dark:bg-input/30',
  {
    variants: {
      size: {
        sm: 'h-9 px-3 py-1 text-sm',
        md: 'h-10 px-3 py-1 text-base leading-5',
        lg: 'h-12 px-4 py-2 text-base',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

type InputProps = Omit<ComponentProps<'input'>, 'size'> & VariantProps<typeof inputVariants>;

function Input({ className, size, ...props }: InputProps) {
  return <input className={cn(inputVariants({ size }), className)} {...props} />;
}

export { Input };
export type { InputProps };
