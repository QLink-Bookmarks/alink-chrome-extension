import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/cn';

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium outline-none transition-all focus-visible:ring-[3px] focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default:
          'bg-primary text-primary-foreground shadow-sm shadow-black/5 hover:bg-primary/90 active:bg-primary/90',
        primary:
          'bg-primary text-primary-foreground shadow-qlink-sm hover:bg-primary/90 active:bg-primary/90',
        outline:
          'border border-border bg-background text-foreground shadow-sm shadow-black/5 hover:bg-accent hover:text-accent-foreground active:bg-accent active:text-accent-foreground dark:border-input dark:bg-input/30 dark:hover:bg-input/50 dark:active:bg-input/50',
        secondary:
          'bg-secondary text-secondary-foreground shadow-sm shadow-black/5 hover:bg-secondary/80 active:bg-secondary/80',
        ghost:
          'text-foreground hover:bg-accent active:bg-accent active:text-accent-foreground dark:hover:bg-accent/50 dark:active:bg-accent/50',
        destructive:
          'bg-destructive text-white shadow-sm shadow-black/5 hover:bg-destructive/90 focus-visible:ring-destructive active:bg-destructive/90 dark:bg-destructive/60',
        link: 'text-primary underline-offset-4 hover:underline active:underline',
      },
      size: {
        xs: 'h-8 min-w-button-xs gap-1 rounded-sm px-2 text-xs',
        sm: 'h-8 min-w-button-sm gap-1.5 px-3 has-[>svg]:px-2.5',
        default: 'h-9 min-w-button-default px-4 py-2 has-[>svg]:px-3',
        lg: 'h-10 min-w-button-lg px-6 has-[>svg]:px-4',
        icon: 'size-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

type ButtonProps = ComponentProps<'button'> & VariantProps<typeof buttonVariants>;

function Button({ className, variant, size, type = 'button', ...props }: ButtonProps) {
  return (
    <button type={type} className={cn(buttonVariants({ variant, size }), className)} {...props} />
  );
}

export { Button, buttonVariants };
export type { ButtonProps };
